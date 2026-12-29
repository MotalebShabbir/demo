import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  Batch,
  Brooder,
  MeterReading,
  PowerSettings,
  Transaction,
} from '../types.ts'

type StoreData = Map<string | number, Record<string, unknown>>

const stores = new Map<string, StoreData>()
let outboxSeq = 0
let currentVersion = 0
let createdInLastUpgrade: string[] = []

function getStore(name: string): StoreData {
  let s = stores.get(name)
  if (!s) {
    s = new Map()
    stores.set(name, s)
  }
  return s
}

function keyFor(store: string, value: Record<string, unknown>): string | number {
  if (store === 'meta') return String(value.key)
  if (store === 'outbox') return Number(value.seq)
  return String(value.id)
}

const mockDb = {
  put: vi.fn(async (store: string, value: Record<string, unknown>) => {
    const key = keyFor(store, value)
    getStore(store).set(key, structuredClone(value))
    return key
  }),
  add: vi.fn(async (store: string, value: Record<string, unknown>) => {
    if (store === 'outbox') {
      outboxSeq += 1
      const entry = { ...structuredClone(value), seq: outboxSeq }
      getStore(store).set(outboxSeq, entry)
      return outboxSeq
    }
    const key = keyFor(store, value)
    getStore(store).set(key, structuredClone(value))
    return key
  }),
  get: vi.fn(async (store: string, key: string | number) => {
    const item = getStore(store).get(key)
    return item ? structuredClone(item) : undefined
  }),
  getAll: vi.fn(async (store: string) =>
    [...getStore(store).values()].map((item) => structuredClone(item)),
  ),
  delete: vi.fn(async (store: string, key: string | number) => {
    getStore(store).delete(key)
  }),
  transaction: vi.fn((names: string[]) => ({
    objectStore: (name: string) => ({
      clear: async () => {
        if (!names.includes(name)) throw new Error(`Store ${name} not in tx`)
        getStore(name).clear()
      },
    }),
    done: Promise.resolve(),
  })),
  close: vi.fn(),
}

vi.mock('idb', () => ({
  openDB: vi.fn(
    async (
      _name: string,
      version: number,
      opts?: {
        upgrade?: (
          db: {
            objectStoreNames: { contains: (name: string) => boolean }
            createObjectStore: (
              name: string,
              opts?: { keyPath?: string; autoIncrement?: boolean },
            ) => void
          },
          oldVersion: number,
          newVersion: number | null,
        ) => void
      },
    ) => {
      createdInLastUpgrade = []
      if (opts?.upgrade && currentVersion < version) {
        opts.upgrade(
          {
            objectStoreNames: { contains: (name: string) => stores.has(name) },
            createObjectStore: (name: string) => {
              createdInLastUpgrade.push(name)
              getStore(name)
            },
          },
          currentVersion,
          version,
        )
        currentVersion = version
      }
      return mockDb
    },
  ),
}))

const BATCH: Batch = {
  id: 'b-1',
  farm_id: 'f-1',
  name: 'Batch 1',
  species: 'chicken',
  egg_count: 100,
  set_date: '2026-12-08',
  hatched_count: null,
  status: 'active',
  updated_at: '2026-12-08T00:00:00Z',
  deleted: false,
}

const TX: Transaction = {
  id: 't-1',
  farm_id: 'f-1',
  date: '2026-12-08',
  description: 'Feed',
  type: 'expense',
  amount: 500,
  is_asset: false,
  batch_id: 'b-1',
  reverses_id: null,
  group_id: null,
  updated_at: '2026-12-08T00:00:00Z',
  deleted: false,
}

const BROODER: Brooder = {
  id: 'br-1',
  farm_id: 'f-1',
  name: 'Brooder A',
  batch_id: 'b-1',
  batch_name: 'Batch 1',
  watts: 200,
  hours: 24,
  chicks: 50,
  updated_at: '2026-12-08T00:00:00Z',
  deleted: false,
}

const READING: MeterReading = {
  id: 'r-1',
  farm_id: 'f-1',
  at: '2026-12-08T08:00',
  kwh: 100,
  rate: 8.93,
  rate_mode: 'fixed',
  mode: 'shared',
  snapshot: [],
  updated_at: '2026-12-08T00:00:00Z',
  deleted: false,
}

const SETTINGS: PowerSettings = {
  id: 'f-1',
  farm_id: 'f-1',
  rate: 9.5,
  meter_mode: 'farm',
  rate_mode: 'fixed',
  updated_at: '2026-12-08T00:00:00Z',
  deleted: false,
}

describe('db v2 upgrade and outbox', () => {
  beforeEach(() => {
    stores.clear()
    outboxSeq = 0
    currentVersion = 0
    createdInLastUpgrade = []
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('upgrades v1 to v2 by adding only 3 new stores while keeping old data and outbox intact', async () => {
    // Seed an existing v1 database before opening at v2
    currentVersion = 1
    getStore('batches').set(BATCH.id, structuredClone(BATCH) as unknown as Record<string, unknown>)
    getStore('transactions').set(TX.id, structuredClone(TX) as unknown as Record<string, unknown>)
    getStore('meta').set('last_pull_batches', { key: 'last_pull_batches', value: '2026-12-08T00:00:00Z' })
    outboxSeq = 1
    getStore('outbox').set(1, {
      seq: 1,
      table: 'batches',
      row: structuredClone(BATCH),
      created_at: 1000,
    })

    const { DB_VERSION, getAll, getMeta } = await import('./db.ts')
    const { pending } = await import('./outbox.ts')

    expect(DB_VERSION).toBe(2)
    expect(await getAll('batches')).toEqual([BATCH])
    expect(createdInLastUpgrade).toEqual([
      'brooders',
      'meter_readings',
      'power_settings',
    ])
    expect(await getAll('transactions')).toEqual([TX])
    expect(await getMeta('last_pull_batches')).toBe('2026-12-08T00:00:00Z')
    const items = await pending()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ seq: 1, table: 'batches', row: BATCH })
    expect(await getAll('brooders')).toEqual([])
    expect(await getAll('meter_readings')).toEqual([])
    expect(await getAll('power_settings')).toEqual([])
  })

  it('enqueues outbox items in order for legacy and power tables and removes by seq', async () => {
    const { enqueue, pending, removePending } = await import('./outbox.ts')

    const s1 = await enqueue('batches', BATCH)
    const s2 = await enqueue('transactions', TX)
    const s3 = await enqueue('brooders', BROODER)
    const s4 = await enqueue('meter_readings', READING)
    const s5 = await enqueue('power_settings', SETTINGS)

    expect([s1, s2, s3, s4, s5]).toEqual([1, 2, 3, 4, 5])
    const items = await pending()
    expect(items.map((item) => item.table)).toEqual([
      'batches',
      'transactions',
      'brooders',
      'meter_readings',
      'power_settings',
    ])

    await removePending(s3)
    const remaining = await pending()
    expect(remaining.map((item) => item.seq)).toEqual([1, 2, 4, 5])
  })

  it('clears all 7 stores including the 3 new power stores', async () => {
    const { clearAll, getAll, getMeta, put, setMeta } = await import('./db.ts')
    const { enqueue, pending } = await import('./outbox.ts')

    await put('batches', BATCH)
    await put('transactions', TX)
    await put('brooders', BROODER)
    await put('meter_readings', READING)
    await put('power_settings', SETTINGS)
    await setMeta('cursor', 42)
    await enqueue('brooders', BROODER)

    await clearAll()

    expect(await getAll('batches')).toEqual([])
    expect(await getAll('transactions')).toEqual([])
    expect(await getAll('brooders')).toEqual([])
    expect(await getAll('meter_readings')).toEqual([])
    expect(await getAll('power_settings')).toEqual([])
    expect(await getMeta('cursor')).toBeUndefined()
    expect(await pending()).toEqual([])
  })
})
