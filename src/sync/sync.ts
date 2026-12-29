import { getMeta } from '../data/db.ts'
import { supabase } from '../lib/supabase.ts'
import { pull } from './pull.ts'
import { push, SYNC_ERRORS_KEY } from './push.ts'
import type { SyncErrorEntry } from './push.ts'

export interface SyncResult {
  ran: boolean
  pushed: number
  pulled: number
  failed: SyncErrorEntry[]
  error?: string
}

export type SyncListener = (result: SyncResult) => void

let inflight: Promise<SyncResult> | null = null
let lastSyncError: string | null = null
const listeners = new Set<SyncListener>()

export function subscribeSync(listener: SyncListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getLastSyncError(): string | null {
  return lastSyncError
}

export function clearLastSyncError(): void {
  lastSyncError = null
}

export async function waitForSync(): Promise<void> {
  while (inflight) {
    await inflight
  }
}

function notify(result: SyncResult): void {
  if (result.error) {
    lastSyncError = result.error
  } else if (result.ran) {
    lastSyncError = null
  }
  for (const listener of listeners) {
    listener(result)
  }
}

export async function getSyncErrors(): Promise<SyncErrorEntry[]> {
  const list = await getMeta<unknown>(SYNC_ERRORS_KEY)
  return Array.isArray(list) ? (list as SyncErrorEntry[]) : []
}

async function hasActiveSession(): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.getSession()
    return !error && Boolean(data.session?.user)
  } catch {
    return false
  }
}

async function runSync(): Promise<SyncResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ran: false, pushed: 0, pulled: 0, failed: [] }
  }
  if (!(await hasActiveSession())) {
    return { ran: false, pushed: 0, pulled: 0, failed: [] }
  }

  const pushRes = await push()
  if (pushRes.stopped) {
    return {
      ran: true,
      pushed: pushRes.pushed,
      pulled: 0,
      failed: pushRes.failed,
      error: pushRes.error,
    }
  }

  const pullRes = await pull()
  return {
    ran: true,
    pushed: pushRes.pushed,
    pulled:
      pullRes.batches +
      pullRes.transactions +
      pullRes.brooders +
      pullRes.meter_readings +
      pullRes.power_settings,
    failed: pushRes.failed,
    error: pullRes.error,
  }
}

export function syncNow(): Promise<SyncResult> {
  if (inflight) return inflight

  inflight = runSync()
    .then((result) => {
      inflight = null
      notify(result)
      return result
    })
    .catch((err: unknown) => {
      inflight = null
      const result: SyncResult = {
        ran: true,
        pushed: 0,
        pulled: 0,
        failed: [],
        error: err instanceof Error ? err.message : 'Sync failed.',
      }
      notify(result)
      return result
    })

  return inflight
}
