import { removeRejectedPending } from '../data/db.ts'
import type { DataStore, OutboxItem, StoreRowMap } from '../data/db.ts'
import { pending, removePending } from '../data/outbox.ts'
import { supabase } from '../lib/supabase.ts'
import type {
  Batch,
  Brooder,
  MeterReading,
  PowerSettings,
  Transaction,
} from '../types.ts'
import { isPowerTable, normalizeRow, TABLE_COLUMNS, toPayload } from './tables.ts'
import type { PowerTable } from './tables.ts'

export const SYNC_ERRORS_KEY = 'sync_errors'

interface SyncErrorBase {
  seq: number
  id: string
  code: string
  message: string
  at: string
}

export type SyncErrorEntry =
  | (SyncErrorBase & { table: 'batches'; row: Batch })
  | (SyncErrorBase & { table: 'transactions'; row: Transaction })
  | (SyncErrorBase & { table: 'brooders'; row: Brooder })
  | (SyncErrorBase & { table: 'meter_readings'; row: MeterReading })
  | (SyncErrorBase & { table: 'power_settings'; row: PowerSettings })

export interface PushResult {
  pushed: number
  failed: SyncErrorEntry[]
  stopped: boolean
  error?: string
}

const PERMANENT_CODE_RE = /^(22|23)[0-9A-Z]{3}$/

export function isPermanentError(
  error: unknown,
  table?: DataStore,
): error is { code: string; message?: string } {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false
  }
  const code = (error as { code: unknown }).code
  if (typeof code !== 'string') return false
  // check_transaction_integrity() and check_brooder_integrity() raise P0001.
  if ((table === 'transactions' || table === 'brooders') && code === 'P0001') {
    return true
  }
  return PERMANENT_CODE_RE.test(code)
}

function getErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const msg = (error as { message: unknown }).message
    if (typeof msg === 'string' && msg.trim()) return msg
  }
  return error instanceof Error && error.message
    ? error.message
    : 'Sync failed. Will retry later.'
}

function makeErrorEntry(
  item: OutboxItem,
  code: string,
  message: string,
): SyncErrorEntry {
  return {
    seq: item.seq,
    table: item.table,
    id: item.row.id,
    code,
    message,
    at: new Date().toISOString(),
    row: item.row,
  } as SyncErrorEntry
}

async function fetchServerRow<S extends DataStore>(
  table: S,
  id: string,
  columns: string,
): Promise<{ row: StoreRowMap[S] | null } | { error: unknown }> {
  try {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq('id', id)
      .maybeSingle()
    if (error) return { error }
    if (data === null) return { row: null }
    return {
      row: normalizeRow(table, data as unknown as Record<string, unknown>),
    }
  } catch (err) {
    return { error: err }
  }
}

async function hasActiveSession(): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.getSession()
    return !error && Boolean(data.session?.user)
  } catch {
    return false
  }
}

async function handlePermanentPowerError(
  item: OutboxItem & { table: PowerTable },
  code: string,
  message: string,
): Promise<{ entry?: SyncErrorEntry; error?: string }> {
  const check = await fetchServerRow(
    item.table,
    item.row.id,
    TABLE_COLUMNS[item.table],
  )
  if ('error' in check) {
    return { error: getErrorMessage(check.error) }
  }

  const entry = makeErrorEntry(item, code, message)
  const resolution =
    check.row !== null
      ? { action: 'replace' as const, row: check.row }
      : { action: 'delete' as const }

  await removeRejectedPending(
    item.seq,
    item.table,
    item.row.id,
    entry,
    SYNC_ERRORS_KEY,
    resolution,
  )
  return { entry }
}

export async function push(): Promise<PushResult> {
  if (!(await hasActiveSession())) {
    return { pushed: 0, failed: [], stopped: true }
  }

  const items = await pending()
  let pushed = 0
  const failed: SyncErrorEntry[] = []

  for (const item of items) {
    const opts =
      item.table === 'transactions'
        ? { onConflict: 'id', ignoreDuplicates: true }
        : { onConflict: 'id' }

    let error: unknown = null
    try {
      const res = await supabase
        .from(item.table)
        .upsert(toPayload(item.table, item.row), opts)
      error = res.error
    } catch (err) {
      error = err
    }

    if (!error) {
      await removePending(item.seq)
      pushed += 1
      continue
    }

    if (!isPermanentError(error, item.table)) {
      return {
        pushed,
        failed,
        stopped: true,
        error: getErrorMessage(error),
      }
    }

    const message = getErrorMessage(error)

    if (item.table === 'transactions') {
      const check = await fetchServerRow('transactions', item.row.id, 'id')
      if ('error' in check) {
        return {
          pushed,
          failed,
          stopped: true,
          error: getErrorMessage(check.error),
        }
      }
      if (check.row !== null) {
        await removePending(item.seq)
        pushed += 1
        continue
      }
      const entry = makeErrorEntry(item, error.code, message)
      await removeRejectedPending(
        item.seq,
        'transactions',
        item.row.id,
        entry,
        SYNC_ERRORS_KEY,
        { action: 'delete' },
      )
      failed.push(entry)
      continue
    }

    if (isPowerTable(item.table)) {
      const outcome = await handlePermanentPowerError(
        item as OutboxItem & { table: PowerTable },
        error.code,
        message,
      )
      if (outcome.error !== undefined) {
        return { pushed, failed, stopped: true, error: outcome.error }
      }
      if (outcome.entry) failed.push(outcome.entry)
      continue
    }

    const entry = makeErrorEntry(item, error.code, message)
    await removeRejectedPending(
      item.seq,
      'batches',
      item.row.id,
      entry,
      SYNC_ERRORS_KEY,
      { action: 'keep' },
    )
    failed.push(entry)
  }

  return { pushed, failed, stopped: false }
}
