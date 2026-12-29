import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'
import type {
  Batch,
  Brooder,
  MeterReading,
  PowerSettings,
  Transaction,
} from '../types.ts'

export const DB_NAME = 'agro-app-db'
export const DB_VERSION = 2

export type DataStore =
  | 'batches'
  | 'transactions'
  | 'brooders'
  | 'meter_readings'
  | 'power_settings'

export type OutboxTable = DataStore

export type StoreRowMap = {
  batches: Batch
  transactions: Transaction
  brooders: Brooder
  meter_readings: MeterReading
  power_settings: PowerSettings
}

export type OutboxRecord = {
  [K in DataStore]: {
    seq?: number
    table: K
    row: StoreRowMap[K]
    created_at: number
  }
}[DataStore]

export type OutboxItem = {
  [K in DataStore]: {
    seq: number
    table: K
    row: StoreRowMap[K]
    created_at: number
  }
}[DataStore]

interface MetaRecord {
  key: string
  value: unknown
}

export interface AgroDB extends DBSchema {
  batches: { key: string; value: Batch }
  transactions: { key: string; value: Transaction }
  brooders: { key: string; value: Brooder }
  meter_readings: { key: string; value: MeterReading }
  power_settings: { key: string; value: PowerSettings }
  outbox: { key: number; value: OutboxRecord }
  meta: { key: string; value: MetaRecord }
}

export const DATA_STORES = [
  'batches',
  'transactions',
  'brooders',
  'meter_readings',
  'power_settings',
] as const

export interface OutboxWrite {
  table: DataStore
  row: StoreRowMap[DataStore]
}

const ALL_STORES = [...DATA_STORES, 'outbox', 'meta'] as const

let dbPromise: Promise<IDBPDatabase<AgroDB>> | null = null
const outboxListeners = new Set<() => void>()

export function subscribeOutbox(listener: () => void): () => void {
  outboxListeners.add(listener)
  return () => {
    outboxListeners.delete(listener)
  }
}

export function notifyOutboxChanged(): void {
  for (const listener of outboxListeners) {
    listener()
  }
}

export function abortQuietly(tx: { abort: () => void; done: Promise<void> }): void {
  tx.done.catch(() => {})
  try {
    tx.abort()
  } catch {
    // Transaction may already be finished or aborted.
  }
}

function makeOutboxRecord<S extends DataStore>(
  table: S,
  row: StoreRowMap[S],
): OutboxRecord {
  return { table, row, created_at: Date.now() } as OutboxRecord
}

function ensureStore(
  db: IDBPDatabase<AgroDB>,
  name: (typeof ALL_STORES)[number],
  opts: IDBObjectStoreParameters,
): void {
  if (!db.objectStoreNames.contains(name)) {
    db.createObjectStore(name, opts)
  }
}

export function getDb(): Promise<IDBPDatabase<AgroDB>> {
  if (!dbPromise) {
    dbPromise = openDB<AgroDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          ensureStore(db, 'batches', { keyPath: 'id' })
          ensureStore(db, 'transactions', { keyPath: 'id' })
          ensureStore(db, 'outbox', { keyPath: 'seq', autoIncrement: true })
          ensureStore(db, 'meta', { keyPath: 'key' })
        }
        if (oldVersion < 2) {
          ensureStore(db, 'brooders', { keyPath: 'id' })
          ensureStore(db, 'meter_readings', { keyPath: 'id' })
          ensureStore(db, 'power_settings', { keyPath: 'id' })
        }
      },
      blocking() {
        const pendingClose = dbPromise
        dbPromise = null
        void pendingClose?.then((db) => db.close())
      },
      terminated() {
        dbPromise = null
      },
    }).catch((err: unknown) => {
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

export async function put<S extends DataStore>(
  store: S,
  row: StoreRowMap[S],
): Promise<string> {
  const db = await getDb()
  return db.put(store, row as never)
}

export async function getAll<S extends DataStore>(
  store: S,
): Promise<StoreRowMap[S][]> {
  const db = await getDb()
  return (await db.getAll(store)) as StoreRowMap[S][]
}

export async function getMeta<T = unknown>(key: string): Promise<T | undefined> {
  const db = await getDb()
  const record = await db.get('meta', key)
  return record ? (record.value as T) : undefined
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await getDb()
  await db.put('meta', { key, value })
}

export async function clearAll(): Promise<void> {
  const db = await getDb()
  const tx = db.transaction([...ALL_STORES], 'readwrite')
  await Promise.all([
    ...ALL_STORES.map((name) => tx.objectStore(name).clear()),
    tx.done,
  ])
  notifyOutboxChanged()
}

export async function countStore(
  store: DataStore | 'outbox',
): Promise<number> {
  const db = await getDb()
  return db.count(store)
}

const RESTORE_STORES = [...DATA_STORES, 'outbox'] as const

export async function restoreLocalBackup(entries: OutboxWrite[]): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(RESTORE_STORES, 'readwrite')
  try {
    const counts = await Promise.all([
      ...DATA_STORES.map((store) => tx.objectStore(store).count()),
      tx.objectStore('outbox').count(),
    ])
    if (counts.some((n) => n > 0)) {
      throw new Error('Restore is only allowed on an empty account.')
    }
    const ops: Promise<unknown>[] = []
    for (const entry of entries) {
      ops.push(tx.objectStore(entry.table).put(entry.row as never))
      ops.push(
        tx.objectStore('outbox').add(makeOutboxRecord(entry.table, entry.row)),
      )
    }
    await Promise.all([...ops, tx.done])
  } catch (err) {
    abortQuietly(tx)
    throw err
  }
  notifyOutboxChanged()
}

export async function runWithOutbox<S extends DataStore>(
  store: S,
  prepare: (existing: StoreRowMap[S][]) => StoreRowMap[S],
): Promise<StoreRowMap[S]> {
  const db = await getDb()
  const tx = db.transaction([store, 'outbox'], 'readwrite')
  let row: StoreRowMap[S]
  try {
    const existing = await tx.objectStore(store).getAll()
    row = prepare(existing as StoreRowMap[S][])
  } catch (err) {
    abortQuietly(tx)
    throw err
  }
  const entry = makeOutboxRecord(store, row)
  await Promise.all([
    tx.objectStore(store).put(row as never),
    tx.objectStore('outbox').add(entry),
    tx.done,
  ])
  notifyOutboxChanged()
  return row
}

export async function runManyWithOutbox<S extends DataStore>(
  store: S,
  prepare: (existing: StoreRowMap[S][]) => StoreRowMap[S][],
): Promise<StoreRowMap[S][]> {
  const db = await getDb()
  const tx = db.transaction([store, 'outbox'], 'readwrite')
  let rows: StoreRowMap[S][]
  try {
    const existing = await tx.objectStore(store).getAll()
    rows = prepare(existing as StoreRowMap[S][])
  } catch (err) {
    abortQuietly(tx)
    throw err
  }
  const ops: Promise<unknown>[] = []
  for (const row of rows) {
    ops.push(tx.objectStore(store).put(row as never))
    ops.push(tx.objectStore('outbox').add(makeOutboxRecord(store, row)))
  }
  try {
    await Promise.all([...ops, tx.done])
  } catch (err) {
    abortQuietly(tx)
    throw err
  }
  notifyOutboxChanged()
  return rows
}

export async function putWithOutbox<S extends DataStore>(
  store: S,
  row: StoreRowMap[S],
): Promise<StoreRowMap[S]> {
  const db = await getDb()
  const tx = db.transaction([store, 'outbox'], 'readwrite')
  const entry = makeOutboxRecord(store, row)
  await Promise.all([
    tx.objectStore(store).put(row as never),
    tx.objectStore('outbox').add(entry),
    tx.done,
  ])
  notifyOutboxChanged()
  return row
}

export async function applyPulledPage<S extends DataStore>(
  store: S,
  rows: StoreRowMap[S][],
  cursorKey?: string,
  cursorValue?: string,
): Promise<number> {
  const db = await getDb()
  const tx = db.transaction([store, 'outbox', 'meta'], 'readwrite')
  const outboxItems = await tx.objectStore('outbox').getAll()
  const pendingIds = new Set(
    outboxItems
      .filter((item) => item.table === store)
      .map((item) => item.row.id),
  )
  const ops: Promise<unknown>[] = []
  let written = 0
  for (const row of rows) {
    if (pendingIds.has(row.id)) continue
    ops.push(tx.objectStore(store).put(row as never))
    written += 1
  }
  if (cursorKey !== undefined && cursorValue !== undefined) {
    ops.push(tx.objectStore('meta').put({ key: cursorKey, value: cursorValue }))
  }
  await Promise.all([...ops, tx.done])
  return written
}

export type RejectedResolution<S extends DataStore = DataStore> =
  | { action: 'keep' }
  | { action: 'delete' }
  | { action: 'replace'; row: StoreRowMap[S] }

export async function removeRejectedPending<S extends DataStore>(
  seq: number,
  table: S,
  rowId: string,
  errorEntry: unknown,
  errorMetaKey = 'sync_errors',
  resolution?: RejectedResolution<S>,
): Promise<void> {
  const mode: RejectedResolution<S> =
    resolution ?? (table === 'transactions' ? { action: 'delete' } : { action: 'keep' })
  const db = await getDb()
  const stores =
    mode.action === 'keep'
      ? (['outbox', 'meta'] as const)
      : ([table, 'outbox', 'meta'] as const)
  const tx = db.transaction([...stores], 'readwrite')
  const existingRecord = await tx.objectStore('meta').get(errorMetaKey)
  const existingList = Array.isArray(existingRecord?.value)
    ? existingRecord.value
    : []
  const nextErrors = [...existingList, errorEntry].slice(-100)
  const ops: Promise<unknown>[] = [
    tx.objectStore('outbox').delete(seq),
    tx.objectStore('meta').put({ key: errorMetaKey, value: nextErrors }),
  ]
  if (mode.action === 'delete') {
    ops.push(tx.objectStore(table).delete(rowId))
  } else if (mode.action === 'replace') {
    ops.push(tx.objectStore(table).put(mode.row as never))
  }
  await Promise.all([...ops, tx.done])
  notifyOutboxChanged()
}
