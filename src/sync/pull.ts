import { applyPulledPage, getMeta } from '../data/db.ts'
import type { DataStore } from '../data/db.ts'
import { supabase } from '../lib/supabase.ts'
import { normalizeRow, SYNC_TABLES, TABLE_COLUMNS } from './tables.ts'

export const PAGE_SIZE = 1000
const OVERLAP_MS = 5000

export const CURSOR_KEYS: Record<DataStore, string> = {
  batches: 'last_pull_batches',
  transactions: 'last_pull_transactions',
  brooders: 'last_pull_brooders',
  meter_readings: 'last_pull_meter_readings',
  power_settings: 'last_pull_power_settings',
}

export interface PullResult {
  batches: number
  transactions: number
  brooders: number
  meter_readings: number
  power_settings: number
  skipped: boolean
  error?: string
}

function parseTimestampParts(iso: string): { ms: number; subMs: string } {
  const ms = Date.parse(iso)
  const match = iso.match(/\.(\d+)/)
  const frac = (match ? match[1] : '').padEnd(9, '0')
  return { ms: Number.isNaN(ms) ? 0 : ms, subMs: frac.slice(3, 9) }
}

export function compareServerTimestamp(a: string, b: string): number {
  const pa = parseTimestampParts(a)
  const pb = parseTimestampParts(b)
  if (pa.ms !== pb.ms) return pa.ms - pb.ms
  if (pa.subMs < pb.subMs) return -1
  if (pa.subMs > pb.subMs) return 1
  return 0
}

function subtractOverlap(iso: string, overlapMs: number): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return iso
  return new Date(Math.max(0, ms - overlapMs)).toISOString()
}

async function hasActiveSession(): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.getSession()
    return !error && Boolean(data.session?.user)
  } catch {
    return false
  }
}

async function pullTable<S extends DataStore>(table: S): Promise<number> {
  const cursorKey = CURSOR_KEYS[table]
  let cursor = await getMeta<string>(cursorKey)
  const since = cursor ? subtractOverlap(cursor, OVERLAP_MS) : undefined
  let pageCursor: { updated_at: string; id: string } | null = null
  let totalWritten = 0

  while (true) {
    let query = supabase
      .from(table)
      .select(TABLE_COLUMNS[table])
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(PAGE_SIZE)

    if (pageCursor) {
      const ts = pageCursor.updated_at.replace('+00:00', 'Z')
      query = query.or(
        `updated_at.gt."${ts}",and(updated_at.eq."${ts}",id.gt."${pageCursor.id}")`,
      )
    } else if (since) {
      query = query.gte('updated_at', since)
    }

    const { data, error } = await query
    if (error) throw error

    const rows = (data ?? []) as unknown as Record<string, unknown>[]
    if (rows.length === 0) break

    let maxUpdatedAt: string | undefined
    for (const row of rows) {
      if (typeof row.updated_at !== 'string' || !row.updated_at) continue
      if (
        maxUpdatedAt === undefined ||
        compareServerTimestamp(row.updated_at, maxUpdatedAt) > 0
      ) {
        maxUpdatedAt = row.updated_at
      }
    }

    const nextCursor =
      maxUpdatedAt &&
      (!cursor || compareServerTimestamp(maxUpdatedAt, cursor) > 0)
        ? maxUpdatedAt
        : cursor

    const written = await applyPulledPage(
      table,
      rows.map((r) => normalizeRow(table, r)),
      nextCursor ? cursorKey : undefined,
      nextCursor,
    )

    totalWritten += written
    cursor = nextCursor

    const last = rows[rows.length - 1]
    const nextKey =
      typeof last.updated_at === 'string' && typeof last.id === 'string'
        ? { updated_at: last.updated_at, id: last.id }
        : null

    if (rows.length < PAGE_SIZE || !nextKey) break
    if (
      pageCursor &&
      pageCursor.updated_at === nextKey.updated_at &&
      pageCursor.id === nextKey.id
    ) {
      break
    }
    pageCursor = nextKey
  }

  return totalWritten
}

export async function pull(): Promise<PullResult> {
  const result: PullResult = {
    batches: 0,
    transactions: 0,
    brooders: 0,
    meter_readings: 0,
    power_settings: 0,
    skipped: false,
  }

  if (!(await hasActiveSession())) {
    return { ...result, skipped: true }
  }

  try {
    for (const table of SYNC_TABLES) {
      result[table] = await pullTable(table)
    }
    return result
  } catch (err) {
    const message =
      typeof err === 'object' &&
      err !== null &&
      'message' in err &&
      typeof (err as { message: unknown }).message === 'string'
        ? (err as { message: string }).message
        : 'Pull failed. Will retry later.'
    return { ...result, error: message }
  }
}
