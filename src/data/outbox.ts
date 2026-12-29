import type {
  Batch,
  Brooder,
  MeterReading,
  PowerSettings,
  Transaction,
} from '../types.ts'
import { getDb, notifyOutboxChanged } from './db.ts'
import type {
  OutboxItem,
  OutboxRecord,
  OutboxTable,
  StoreRowMap,
} from './db.ts'

export type { OutboxItem, OutboxTable }

export async function enqueue(table: 'batches', row: Batch): Promise<number>
export async function enqueue(
  table: 'transactions',
  row: Transaction,
): Promise<number>
export async function enqueue(table: 'brooders', row: Brooder): Promise<number>
export async function enqueue(
  table: 'meter_readings',
  row: MeterReading,
): Promise<number>
export async function enqueue(
  table: 'power_settings',
  row: PowerSettings,
): Promise<number>
export async function enqueue<T extends OutboxTable>(
  table: T,
  row: StoreRowMap[T],
): Promise<number> {
  const db = await getDb()
  const entry = { table, row, created_at: Date.now() } as OutboxRecord
  const seq = await db.add('outbox', entry)
  notifyOutboxChanged()
  return seq
}

export async function pending(): Promise<OutboxItem[]> {
  const db = await getDb()
  const items = await db.getAll('outbox')
  return items
    .filter((item): item is OutboxItem => typeof item.seq === 'number')
    .sort((a, b) => a.seq - b.seq)
}

export async function removePending(seq: number): Promise<void> {
  const db = await getDb()
  await db.delete('outbox', seq)
  notifyOutboxChanged()
}
