import { countStore, DATA_STORES } from '../data/db.ts'
import { supabase } from '../lib/supabase.ts'
import { waitForSync } from './sync.ts'

export type RestoreGuardResult =
  | { ok: true }
  | { ok: false; error: string }

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

export async function checkOnlineEmptyAccount(
  farmId: string,
): Promise<RestoreGuardResult> {
  if (isOffline()) {
    return { ok: false, error: 'You must be online to restore a backup.' }
  }

  let hasSession = false
  try {
    const { data, error } = await supabase.auth.getSession()
    hasSession = !error && Boolean(data.session?.user)
  } catch {
    hasSession = false
  }
  if (!hasSession) {
    return {
      ok: false,
      error: 'You must be online and signed in to restore a backup.',
    }
  }

  await waitForSync()

  const localCounts = await Promise.all([
    ...DATA_STORES.map((store) => countStore(store)),
    countStore('outbox'),
  ])
  if (localCounts.some((n) => n > 0)) {
    return {
      ok: false,
      error: 'Restore is only allowed on an empty account.',
    }
  }

  for (const table of DATA_STORES) {
    try {
      const { data, error } = await supabase
        .from(table)
        .select('id')
        .eq('farm_id', farmId)
        .limit(1)
      if (error) {
        return {
          ok: false,
          error: `Could not verify server data: ${error.message}`,
        }
      }
      if (Array.isArray(data) && data.length > 0) {
        return {
          ok: false,
          error: 'Restore is only allowed on an empty account.',
        }
      }
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Could not verify server data: ${err.message}`
            : 'Could not verify server data.',
      }
    }
  }

  return { ok: true }
}
