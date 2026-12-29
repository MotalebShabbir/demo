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
let txLog: string[][] = []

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

function makeTx(names: string[]) {
  txLog.push([...names])
  const ops: Promise<unknown>[] = []
  return {
    objectStore: (name: string) => {
      if (!names.includes(name)) throw new Error(`Store ${name} not in tx`)
      const store = getStore(name)
      return {
        get: (key: string | number) => {
          const item = store.get(key)
          return Promise.resolve(item ? structuredClone(item) : undefined)
        },
        getAll: () =>
          Promise.resolve([...store.values()].map((v) => structuredClone(v))),
        put: (value: Record<string, unknown>) => {
          const key = keyFor(name, value)
          store.set(key, structuredClone(value))
          const p = Promise.resolve(key)
          ops.push(p)
          return p
        },
        add: (value: Record<string, unknown>) => {
          if (name === 'outbox') {
            outboxSeq += 1
            const seq = outboxSeq
            store.set(seq, { ...structuredClone(value), seq })
            const p = Promise.resolve(seq)
            ops.push(p)
            return p
          }
          const key = keyFor(name, value)
          store.set(key, structuredClone(value))
          const p = Promise.resolve(key)
          ops.push(p)
          return p
        },
        delete: (key: string | number) => {
          store.delete(key)
          const p = Promise.resolve()
          ops.push(p)
          return p
        },
        clear: () => {
          store.clear()
          const p = Promise.resolve()
          ops.push(p)
          return p
        },
      }
    },
    get done() {
      return Promise.all(ops).then(() => undefined)
    },
  }
}

const mockDb = {
  get: vi.fn(async (store: string, key: string | number) => {
    const item = getStore(store).get(key)
    return item ? structuredClone(item) : undefined
  }),
  getAll: vi.fn(async (store: string) =>
    [...getStore(store).values()].map((item) => structuredClone(item)),
  ),
  put: vi.fn(async (store: string, value: Record<string, unknown>) => {
    const key = keyFor(store, value)
    getStore(store).set(key, structuredClone(value))
    return key
  }),
  add: vi.fn(async (store: string, value: Record<string, unknown>) => {
    if (store === 'outbox') {
      outboxSeq += 1
      getStore(store).set(outboxSeq, { ...structuredClone(value), seq: outboxSeq })
      return outboxSeq
    }
    const key = keyFor(store, value)
    getStore(store).set(key, structuredClone(value))
    return key
  }),
  delete: vi.fn(async (store: string, key: string | number) => {
    getStore(store).delete(key)
  }),
  transaction: vi.fn((names: string[]) => makeTx(names)),
  close: vi.fn(),
}

vi.mock('idb', () => ({
  openDB: vi.fn(async () => mockDb),
}))

const mockGetSession = vi.fn()
const mockUpsert = vi.fn()
const mockSelect = vi.fn()
const mockMaybeSingle = vi.fn()
const mockFrom = vi.fn()

function createSelectBuilder(table: string, columns: string) {
  const state: {
    table: string
    columns: string
    orders: Array<[string, boolean]>
    limit?: number
    gte?: [string, string]
    or?: string
    eq?: [string, string]
  } = { table, columns, orders: [] }

  const builder = {
    order: (col: string, opts?: { ascending?: boolean }) => {
      state.orders.push([col, opts?.ascending ?? true])
      return builder
    },
    limit: (n: number) => {
      state.limit = n
      return builder
    },
    gte: (col: string, val: string) => {
      state.gte = [col, val]
      return builder
    },
    or: (filter: string) => {
      state.or = filter
      return builder
    },
    eq: (col: string, val: string) => {
      state.eq = [col, val]
      return builder
    },
    maybeSingle: () => Promise.resolve(mockMaybeSingle(state)),
    then: (
      onFulfilled?: (v: unknown) => unknown,
      onRejected?: (e: unknown) => unknown,
    ) => Promise.resolve(mockSelect(state)).then(onFulfilled, onRejected),
  }
  return builder
}

vi.mock('../lib/supabase.ts', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
    },
    from: (table: string) => {
      mockFrom(table)
      return {
        upsert: (payload: unknown, opts?: unknown) => mockUpsert(table, payload, opts),
        select: (columns: string) => createSelectBuilder(table, columns),
      }
    },
  },
}))

const { clearAll, getAll, getMeta, put, putWithOutbox, setMeta } = await import(
  '../data/db.ts'
)
const { pending } = await import('../data/outbox.ts')
const { isPermanentError, push, SYNC_ERRORS_KEY } = await import('./push.ts')
const { compareServerTimestamp, PAGE_SIZE, pull } = await import('./pull.ts')
const {
  clearLastSyncError,
  getLastSyncError,
  getSyncErrors,
  subscribeSync,
  syncNow,
  waitForSync,
} = await import('./sync.ts')

const BATCH: Batch = {
  id: 'b-1',
  farm_id: 'f-1',
  name: 'Batch 1',
  species: 'chicken',
  egg_count: 100,
  set_date: '2026-12-08',
  hatched_count: null,
  status: 'active',
  updated_at: '2026-12-08T00:00:00.000Z',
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
  updated_at: '2026-12-08T00:00:00.000Z',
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
  updated_at: '2026-12-28T00:00:00.000Z',
  deleted: false,
}

const READING: MeterReading = {
  id: 'mr-1',
  farm_id: 'f-1',
  at: '2026-12-28T08:30',
  kwh: 125.5,
  rate: 8.93,
  rate_mode: 'fixed',
  mode: 'shared',
  snapshot: [
    {
      id: 'br-1',
      name: 'Brooder A',
      batch_id: 'b-1',
      batch_name: 'Batch 1',
      watts: 200,
      hours: 24,
      chicks: 50,
    },
  ],
  updated_at: '2026-12-28T08:30:00.000Z',
  deleted: false,
}

const SETTINGS: PowerSettings = {
  id: 'f-1',
  farm_id: 'f-1',
  rate: 8.93,
  meter_mode: 'shared',
  rate_mode: 'fixed',
  updated_at: '2026-12-28T00:00:00.000Z',
  deleted: false,
}

describe('sync (mocked Supabase)', () => {
  beforeEach(async () => {
    stores.clear()
    outboxSeq = 0
    txLog = []
    vi.clearAllMocks()
    vi.useRealTimers()
    vi.stubGlobal('navigator', { onLine: true })
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'u-1' } } },
      error: null,
    })
    mockUpsert.mockResolvedValue({ error: null })
    mockSelect.mockResolvedValue({ data: [], error: null })
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })
    clearLastSyncError()
    await clearAll()
    txLog = []
    vi.clearAllMocks()
  })

  it('skips push, pull, and syncNow when there is no session', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null })
    await putWithOutbox('batches', BATCH)

    expect(await push()).toEqual({ pushed: 0, failed: [], stopped: true })
    expect(await pull()).toEqual({
      batches: 0,
      transactions: 0,
      brooders: 0,
      meter_readings: 0,
      power_settings: 0,
      skipped: true,
    })
    expect(await syncNow()).toEqual({ ran: false, pushed: 0, pulled: 0, failed: [] })
    expect(mockFrom).not.toHaveBeenCalled()
    expect(await pending()).toHaveLength(1)
  })

  it('skips syncNow when offline', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await putWithOutbox('batches', BATCH)

    expect(await syncNow()).toEqual({ ran: false, pushed: 0, pulled: 0, failed: [] })
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('runs only one sync at a time for concurrent syncNow calls', async () => {
    await putWithOutbox('batches', BATCH)
    let resolveUpsert!: (v: { error: null }) => void
    let markStarted!: () => void
    const upsertStarted = new Promise<void>((resolve) => {
      markStarted = resolve
    })
    mockUpsert.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpsert = resolve
          markStarted()
        }),
    )

    const p1 = syncNow()
    const p2 = syncNow()
    expect(p1).toBe(p2)

    await upsertStarted
    try {
      expect(mockUpsert).toHaveBeenCalledTimes(1)
    } finally {
      resolveUpsert({ error: null })
    }

    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1).toEqual(r2)
    expect(r1.pushed).toBe(1)
    expect(mockUpsert).toHaveBeenCalledTimes(1)
  })

  it('pushes all 5 tables in seq order without updated_at and removes outbox only after success', async () => {
    await putWithOutbox('batches', BATCH)
    await putWithOutbox('transactions', TX)
    await putWithOutbox('brooders', BROODER)
    await putWithOutbox('meter_readings', READING)
    await putWithOutbox('power_settings', SETTINGS)

    const order: string[] = []
    mockUpsert.mockImplementation(async (table: string) => {
      order.push(table)
      // Must still be in outbox while upsert is in flight
      if (table === 'batches') expect(await pending()).toHaveLength(5)
      if (table === 'power_settings') expect(await pending()).toHaveLength(1)
      return { error: null }
    })

    const res = await push()
    expect(res).toEqual({ pushed: 5, failed: [], stopped: false })
    expect(order).toEqual([
      'batches',
      'transactions',
      'brooders',
      'meter_readings',
      'power_settings',
    ])
    expect(await pending()).toEqual([])

    for (let i = 0; i < 5; i += 1) {
      const [table, payload, opts] = mockUpsert.mock.calls[i]
      expect(table).toBe(order[i])
      expect(payload).not.toHaveProperty('updated_at')
      expect(opts).toEqual(
        table === 'transactions'
          ? { onConflict: 'id', ignoreDuplicates: true }
          : { onConflict: 'id' },
      )
    }
    expect(mockUpsert.mock.calls[2][1]).toMatchObject({
      id: 'br-1',
      name: 'Brooder A',
      watts: 200,
    })
    expect(mockUpsert.mock.calls[3][1]).toMatchObject({
      id: 'mr-1',
      at: '2026-12-28T08:30',
      kwh: 125.5,
      rate_mode: 'fixed',
    })
    expect(mockUpsert.mock.calls[4][1]).toMatchObject({
      id: 'f-1',
      rate: 8.93,
      meter_mode: 'shared',
      rate_mode: 'fixed',
    })
  })

  it('handles 22xxx, 23xxx, and tx/brooder P0001 as permanent errors, checks server before deleting, and continues', async () => {
    expect(isPermanentError({ code: '23505' })).toBe(true)
    expect(isPermanentError({ code: '22P02' })).toBe(true)
    expect(isPermanentError({ code: 'P0001' })).toBe(false)
    expect(isPermanentError({ code: 'P0001' }, 'batches')).toBe(false)
    expect(isPermanentError({ code: 'P0001' }, 'transactions')).toBe(true)
    expect(isPermanentError({ code: 'P0001' }, 'brooders')).toBe(true)
    expect(isPermanentError({ code: 'P0001' }, 'meter_readings')).toBe(false)
    expect(isPermanentError({ code: 'P0001' }, 'power_settings')).toBe(false)
    expect(isPermanentError({ code: '42501' }, 'transactions')).toBe(false)
    expect(isPermanentError(new TypeError('Failed to fetch'))).toBe(false)

    const badTxP0001: Transaction = { ...TX, id: 't-p0001' }
    const badBatch: Batch = { ...BATCH, id: 'b-bad' }
    const goodTx: Transaction = { ...TX, id: 't-good' }
    await putWithOutbox('transactions', TX)
    await putWithOutbox('transactions', badTxP0001)
    await putWithOutbox('batches', badBatch)
    await putWithOutbox('transactions', goodTx)

    mockUpsert
      .mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate reversal' } })
      .mockResolvedValueOnce({ error: { code: 'P0001', message: 'cannot reverse a reversal transaction' } })
      .mockResolvedValueOnce({ error: { code: '22P02', message: 'invalid uuid' } })
      .mockResolvedValueOnce({ error: null })
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })

    const notified: number[] = []
    const unsub = subscribeSync((result) => notified.push(result.failed.length))

    const result = await syncNow()
    unsub()

    expect(result.pushed).toBe(1)
    expect(result.failed).toHaveLength(3)
    expect(notified).toEqual([3])
    expect(await pending()).toEqual([])
    expect(mockMaybeSingle).toHaveBeenCalledTimes(2)

    // Rejected transactions must be deleted locally; good transaction stays
    const localTx = await getAll('transactions')
    expect(localTx.map((t) => t.id)).toEqual(['t-good'])

    // Rejected batch stays locally (only transactions are deleted)
    const localBatches = await getAll('batches')
    expect(localBatches.map((b) => b.id)).toEqual(['b-bad'])

    const errors = await getSyncErrors()
    expect(errors).toHaveLength(3)
    expect(errors[0]).toMatchObject({
      table: 'transactions',
      id: 't-1',
      code: '23505',
      row: TX,
    })
    expect(errors[1]).toMatchObject({
      table: 'transactions',
      id: 't-p0001',
      code: 'P0001',
      row: badTxP0001,
    })
    expect(errors[2]).toMatchObject({
      table: 'batches',
      id: 'b-bad',
      code: '22P02',
      row: badBatch,
    })
    expect(await getMeta(SYNC_ERRORS_KEY)).toEqual(errors)
  })

  it('keeps local transaction and only removes outbox if rejected id already exists on server', async () => {
    const nextTx: Transaction = { ...TX, id: 't-next' }
    await putWithOutbox('transactions', TX)
    await putWithOutbox('transactions', nextTx)

    mockUpsert
      .mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate key' } })
      .mockResolvedValueOnce({ error: null })
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 't-1' }, error: null })

    const res = await push()
    expect(res).toEqual({ pushed: 2, failed: [], stopped: false })
    expect(await pending()).toEqual([])
    expect((await getAll('transactions')).map((t) => t.id)).toEqual(['t-1', 't-next'])
    expect(await getSyncErrors()).toEqual([])
  })

  it('stops and deletes nothing when transaction existence check fails', async () => {
    const nextTx: Transaction = { ...TX, id: 't-next' }
    await putWithOutbox('transactions', TX)
    await putWithOutbox('transactions', nextTx)

    mockUpsert.mockResolvedValueOnce({
      error: { code: 'P0001', message: 'batch_id must belong to the same farm' },
    })
    mockMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: 'select failed' },
    })

    const res = await push()
    expect(res).toEqual({ pushed: 0, failed: [], stopped: true, error: 'select failed' })
    expect(mockUpsert).toHaveBeenCalledTimes(1)
    expect(await pending()).toHaveLength(2)
    expect((await getAll('transactions')).map((t) => t.id)).toEqual(['t-1', 't-next'])
    expect(await getSyncErrors()).toEqual([])
  })

  it('stops on non-permanent errors (including batch P0001) and keeps outbox and local rows intact', async () => {
    await putWithOutbox('batches', BATCH)
    await putWithOutbox('transactions', TX)

    mockUpsert.mockResolvedValueOnce({
      error: { code: 'P0001', message: 'batch trigger error' },
    })

    const res = await syncNow()
    expect(res.error).toBe('batch trigger error')
    expect(res.failed).toEqual([])
    expect(await pending()).toHaveLength(2)
    expect(await getAll('transactions')).toEqual([TX])
    expect(await getSyncErrors()).toEqual([])
    expect(mockSelect).not.toHaveBeenCalled()

    // Network throw also stops without deleting anything
    mockUpsert.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const res2 = await push()
    expect(res2.stopped).toBe(true)
    expect(res2.error).toBe('Failed to fetch')
    expect(await pending()).toHaveLength(2)
    expect(await getAll('transactions')).toEqual([TX])
  })

  it('checks outbox and writes pulled rows in one IDB transaction without overwriting pending', async () => {
    const localPendingBatch: Batch = { ...BATCH, name: 'Local Edit' }
    await putWithOutbox('batches', localPendingBatch)
    const existingServerTx: Transaction = { ...TX, id: 't-old', description: 'Old' }
    await put('transactions', existingServerTx)
    txLog = []

    const serverBatchPending: Batch = {
      ...BATCH,
      name: 'Server Stale',
      updated_at: '2026-12-27T10:00:00.123456+00:00',
    }
    const serverBatchNew: Batch = {
      ...BATCH,
      id: 'b-2',
      name: 'Server New',
      updated_at: '2026-12-27T10:05:00.000000+00:00',
    }
    const serverTxNew: Record<string, unknown> = {
      ...TX,
      id: 't-2',
      amount: '1234.50',
      updated_at: '2026-12-27T10:06:00.000000+00:00',
    }

    mockSelect
      .mockResolvedValueOnce({ data: [serverBatchPending, serverBatchNew], error: null })
      .mockResolvedValueOnce({ data: [serverTxNew], error: null })

    const res = await pull()
    expect(res).toEqual({
      batches: 1,
      transactions: 1,
      brooders: 0,
      meter_readings: 0,
      power_settings: 0,
      skipped: false,
    })

    // Single transaction includes outbox + data store + meta
    expect(txLog).toContainEqual(['batches', 'outbox', 'meta'])
    expect(txLog).toContainEqual(['transactions', 'outbox', 'meta'])

    const batches = await getAll('batches')
    expect(batches.find((b) => b.id === 'b-1')?.name).toBe('Local Edit')
    expect(batches.find((b) => b.id === 'b-2')?.name).toBe('Server New')

    const txns = await getAll('transactions')
    expect(txns.find((t) => t.id === 't-2')?.amount).toBe(1234.5)

    // Pulled rows must NOT enter outbox
    const outbox = await pending()
    expect(outbox).toHaveLength(1)
    expect(outbox[0].row.id).toBe('b-1')
  })

  it('paginates in 1000-row pages and uses only server updated_at for cursor', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'))

    expect(compareServerTimestamp('2026-12-27T10:00:00.123456+00:00', '2026-12-27T10:00:00.123789+00:00')).toBeLessThan(0)
    expect(compareServerTimestamp('2026-12-27T10:00:00.123Z', '2026-12-27T10:00:00.123+00:00')).toBe(0)

    const page1 = Array.from({ length: PAGE_SIZE }, (_, i) => ({
      ...BATCH,
      id: `b-${String(i).padStart(4, '0')}`,
      updated_at: '2026-12-20T08:00:00.000000+00:00',
    }))
    const page2 = [
      {
        ...BATCH,
        id: 'b-1000',
        updated_at: '2026-12-20T09:00:00.555123+00:00',
      },
    ]

    const calls: Array<Record<string, unknown>> = []
    mockSelect.mockImplementation(async (state: Record<string, unknown>) => {
      calls.push(state)
      if (state.table === 'batches' && !state.or) return { data: page1, error: null }
      if (state.table === 'batches' && state.or) return { data: page2, error: null }
      return { data: [], error: null }
    })

    const res = await pull()
    expect(res).toEqual({
      batches: 1001,
      transactions: 0,
      brooders: 0,
      meter_readings: 0,
      power_settings: 0,
      skipped: false,
    })
    expect(calls[0]).toMatchObject({
      table: 'batches',
      orders: [
        ['updated_at', true],
        ['id', true],
      ],
      limit: 1000,
    })
    expect(String(calls[1].or)).toContain('updated_at.gt."2026-12-20T08:00:00.000000Z"')
    expect(String(calls[1].or)).toContain('id.gt."b-0999"')

    // Must use server updated_at, never 2030 device clock
    expect(await getMeta('last_pull_batches')).toBe('2026-12-20T09:00:00.555123+00:00')
    expect(await getMeta('last_pull_transactions')).toBeUndefined()

    // Empty pull must NOT overwrite existing cursor
    calls.length = 0
    await setMeta('last_pull_batches', '2026-12-20T09:00:00.555123+00:00')
    mockSelect.mockImplementation(async (state: Record<string, unknown>) => {
      calls.push(state)
      return { data: [], error: null }
    })
    await pull()
    expect(calls[0].gte).toEqual(['updated_at', '2026-12-20T08:59:55.555Z'])
    expect(await getMeta('last_pull_batches')).toBe('2026-12-20T09:00:00.555123+00:00')
  })

  it('tracks lastSyncError across failures, offline skips, and successful syncs', async () => {
    expect(getLastSyncError()).toBeNull()

    await putWithOutbox('batches', BATCH)
    mockUpsert.mockResolvedValueOnce({ error: { code: '500', message: 'server down' } })
    await syncNow()
    expect(getLastSyncError()).toBe('server down')

    vi.stubGlobal('navigator', { onLine: false })
    await syncNow()
    expect(getLastSyncError()).toBe('server down')

    vi.stubGlobal('navigator', { onLine: true })
    mockUpsert.mockResolvedValueOnce({ error: null })
    await syncNow()
    expect(getLastSyncError()).toBeNull()

    await putWithOutbox('batches', BATCH)
    mockUpsert.mockResolvedValueOnce({ error: { code: '503', message: 'unavailable' } })
    await syncNow()
    expect(getLastSyncError()).toBe('unavailable')
    clearLastSyncError()
    expect(getLastSyncError()).toBeNull()
  })

  it('waitForSync waits until an in-flight sync finishes', async () => {
    await waitForSync()

    await putWithOutbox('batches', BATCH)
    let resolveUpsert!: (v: { error: null }) => void
    let markStarted!: () => void
    const upsertStarted = new Promise<void>((resolve) => {
      markStarted = resolve
    })
    mockUpsert.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpsert = resolve
          markStarted()
        }),
    )

    const order: string[] = []
    const syncPromise = syncNow().then(() => order.push('sync-done'))
    const waitPromise = waitForSync().then(() => order.push('wait-done'))

    await upsertStarted
    expect(order).toEqual([])

    resolveUpsert({ error: null })
    await Promise.all([syncPromise, waitPromise])
    expect(order).toEqual(['sync-done', 'wait-done'])
  })

  it('replaces local power row with server row and logs sync_errors on permanent error when row exists on server', async () => {
    const badBrooder: Brooder = { ...BROODER, id: 'br-1', name: 'Bad Edit', batch_id: 'other-farm' }
    const badReading: MeterReading = { ...READING, id: 'mr-1', kwh: -5 }
    const badSettings: PowerSettings = { ...SETTINGS, rate: -2 }
    const goodBrooder: Brooder = { ...BROODER, id: 'br-good', name: 'Good' }

    await putWithOutbox('brooders', badBrooder)
    await putWithOutbox('meter_readings', badReading)
    await putWithOutbox('power_settings', badSettings)
    await putWithOutbox('brooders', goodBrooder)

    const serverBrooder = {
      ...BROODER,
      name: 'Server Brooder',
      watts: '250.0000',
      hours: '18.5000',
      chicks: '40',
      updated_at: '2026-12-28T09:00:00+00:00',
    }
    const serverReading = {
      ...READING,
      at: '2026-12-28T08:30:45',
      kwh: '140.2500',
      rate: '9.1000',
      snapshot: [{ ...READING.snapshot[0], watts: '200.0000', hours: '24.0000', chicks: '50' }],
      updated_at: '2026-12-28T09:01:00+00:00',
    }
    const serverSettings = {
      ...SETTINGS,
      rate: '9.5000',
      meter_mode: 'farm',
      updated_at: '2026-12-28T09:02:00+00:00',
    }

    mockUpsert
      .mockResolvedValueOnce({ error: { code: 'P0001', message: 'batch_id must belong to the same farm' } })
      .mockResolvedValueOnce({ error: { code: '23514', message: 'kwh must be >= 0' } })
      .mockResolvedValueOnce({ error: { code: '23514', message: 'rate must be > 0' } })
      .mockResolvedValueOnce({ error: null })

    mockMaybeSingle
      .mockResolvedValueOnce({ data: serverBrooder, error: null })
      .mockResolvedValueOnce({ data: serverReading, error: null })
      .mockResolvedValueOnce({ data: serverSettings, error: null })

    const res = await push()
    expect(res.pushed).toBe(1)
    expect(res.stopped).toBe(false)
    expect(res.failed).toHaveLength(3)
    expect(await pending()).toEqual([])

    const localBrooders = await getAll('brooders')
    expect(localBrooders.find((b) => b.id === 'br-1')).toMatchObject({
      name: 'Server Brooder',
      watts: 250,
      hours: 18.5,
      chicks: 40,
    })
    expect(localBrooders.find((b) => b.id === 'br-good')?.name).toBe('Good')

    const localReadings = await getAll('meter_readings')
    expect(localReadings[0]).toMatchObject({
      id: 'mr-1',
      at: '2026-12-28T08:30',
      kwh: 140.25,
      rate: 9.1,
    })
    expect(localReadings[0].snapshot[0]).toMatchObject({ watts: 200, hours: 24, chicks: 50 })

    const localSettings = await getAll('power_settings')
    expect(localSettings[0]).toMatchObject({
      id: 'f-1',
      rate: 9.5,
      meter_mode: 'farm',
    })

    const errors = await getSyncErrors()
    expect(errors).toHaveLength(3)
    expect(errors[0]).toMatchObject({ table: 'brooders', id: 'br-1', code: 'P0001', row: badBrooder })
    expect(errors[1]).toMatchObject({ table: 'meter_readings', id: 'mr-1', code: '23514', row: badReading })
    expect(errors[2]).toMatchObject({ table: 'power_settings', id: 'f-1', code: '23514', row: badSettings })
  })

  it('deletes local power row and logs sync_errors on permanent error when row does not exist on server', async () => {
    await putWithOutbox('brooders', BROODER)
    await putWithOutbox('meter_readings', READING)
    await putWithOutbox('power_settings', SETTINGS)

    mockUpsert
      .mockResolvedValueOnce({ error: { code: 'P0001', message: 'batch_id must belong to the same farm' } })
      .mockResolvedValueOnce({ error: { code: '22P02', message: 'bad timestamp' } })
      .mockResolvedValueOnce({ error: { code: '23514', message: 'bad rate' } })
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })

    const res = await push()
    expect(res.pushed).toBe(0)
    expect(res.stopped).toBe(false)
    expect(res.failed).toHaveLength(3)
    expect(await pending()).toEqual([])
    expect(await getAll('brooders')).toEqual([])
    expect(await getAll('meter_readings')).toEqual([])
    expect(await getAll('power_settings')).toEqual([])

    const errors = await getSyncErrors()
    expect(errors.map((e) => e.table)).toEqual(['brooders', 'meter_readings', 'power_settings'])
  })

  it('stops and keeps local row, outbox, and sync_errors intact when power server verification fails', async () => {
    const nextBrooder: Brooder = { ...BROODER, id: 'br-2' }
    await putWithOutbox('brooders', BROODER)
    await putWithOutbox('brooders', nextBrooder)

    mockUpsert.mockResolvedValueOnce({
      error: { code: 'P0001', message: 'batch_id must belong to the same farm' },
    })
    mockMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: 'select failed' },
    })

    const res = await push()
    expect(res).toEqual({ pushed: 0, failed: [], stopped: true, error: 'select failed' })
    expect(mockUpsert).toHaveBeenCalledTimes(1)
    expect(await pending()).toHaveLength(2)
    expect((await getAll('brooders')).map((b) => b.id)).toEqual(['br-1', 'br-2'])
    expect(await getSyncErrors()).toEqual([])

    mockUpsert.mockResolvedValueOnce({
      error: { code: 'P0001', message: 'batch_id must belong to the same farm' },
    })
    mockMaybeSingle.mockRejectedValueOnce(new TypeError('network down'))

    const res2 = await push()
    expect(res2).toEqual({ pushed: 0, failed: [], stopped: true, error: 'network down' })
    expect(await pending()).toHaveLength(2)
    expect((await getAll('brooders')).map((b) => b.id)).toEqual(['br-1', 'br-2'])
    expect(await getSyncErrors()).toEqual([])
  })

  it('pull() uses per-table cursors, truncates meter_readings.at to 16 chars, and skips pending power rows', async () => {
    await putWithOutbox('brooders', { ...BROODER, name: 'Local Pending' })
    txLog = []

    const serverBrooderPending = {
      ...BROODER,
      name: 'Server Stale',
      updated_at: '2026-12-28T10:00:00+00:00',
    }
    const serverBrooderNew = {
      ...BROODER,
      id: 'br-2',
      name: 'Brooder B',
      watts: '100.0000',
      hours: '12.0000',
      chicks: '30',
      updated_at: '2026-12-28T10:01:00+00:00',
    }
    const serverReading = {
      ...READING,
      at: '2026-12-28T08:30:59',
      kwh: '210.5000',
      rate: '8.9300',
      rate_mode: 'auto',
      snapshot: [{ ...READING.snapshot[0], watts: '150.0000', hours: '20.0000', chicks: '25' }],
      updated_at: '2026-12-28T10:02:00+00:00',
    }
    const serverSettings = {
      ...SETTINGS,
      rate: '7.5000',
      meter_mode: 'farm',
      rate_mode: 'auto',
      updated_at: '2026-12-28T10:03:00+00:00',
    }

    mockSelect.mockImplementation(async (state: { table: string }) => {
      if (state.table === 'brooders') return { data: [serverBrooderPending, serverBrooderNew], error: null }
      if (state.table === 'meter_readings') return { data: [serverReading], error: null }
      if (state.table === 'power_settings') return { data: [serverSettings], error: null }
      return { data: [], error: null }
    })

    const res = await pull()
    expect(res).toEqual({
      batches: 0,
      transactions: 0,
      brooders: 1,
      meter_readings: 1,
      power_settings: 1,
      skipped: false,
    })

    expect(txLog).toContainEqual(['brooders', 'outbox', 'meta'])
    expect(txLog).toContainEqual(['meter_readings', 'outbox', 'meta'])
    expect(txLog).toContainEqual(['power_settings', 'outbox', 'meta'])

    const brooders = await getAll('brooders')
    expect(brooders.find((b) => b.id === 'br-1')?.name).toBe('Local Pending')
    expect(brooders.find((b) => b.id === 'br-2')).toMatchObject({
      name: 'Brooder B',
      watts: 100,
      hours: 12,
      chicks: 30,
    })

    const readings = await getAll('meter_readings')
    expect(readings[0].at).toBe('2026-12-28T08:30')
    expect(readings[0].at).toHaveLength(16)
    expect(readings[0].kwh).toBe(210.5)
    expect(readings[0].rate).toBe(8.93)
    expect(readings[0].rate_mode).toBe('auto')
    expect(readings[0].snapshot[0]).toMatchObject({ watts: 150, hours: 20, chicks: 25 })

    const settings = await getAll('power_settings')
    expect(settings[0]).toMatchObject({ rate: 7.5, meter_mode: 'farm', rate_mode: 'auto' })

    expect(await getMeta('last_pull_batches')).toBeUndefined()
    expect(await getMeta('last_pull_transactions')).toBeUndefined()
    expect(await getMeta('last_pull_brooders')).toBe('2026-12-28T10:01:00+00:00')
    expect(await getMeta('last_pull_meter_readings')).toBe('2026-12-28T10:02:00+00:00')
    expect(await getMeta('last_pull_power_settings')).toBe('2026-12-28T10:03:00+00:00')

    // Pulled rows must NOT enter outbox
    const outbox = await pending()
    expect(outbox).toHaveLength(1)
    expect(outbox[0].row.id).toBe('br-1')
  })

  it('syncNow sums pulled rows across all 5 tables', async () => {
    mockSelect.mockImplementation(async (state: { table: string }) => {
      if (state.table === 'batches') return { data: [BATCH], error: null }
      if (state.table === 'transactions') return { data: [TX], error: null }
      if (state.table === 'brooders') return { data: [BROODER], error: null }
      if (state.table === 'meter_readings') return { data: [{ ...READING, at: '2026-12-28T08:30:45' }], error: null }
      if (state.table === 'power_settings') return { data: [SETTINGS], error: null }
      return { data: [], error: null }
    })

    const res = await syncNow()
    expect(res).toEqual({ ran: true, pushed: 0, pulled: 5, failed: [] })
  })

  it('preserves closed batch status through push and pull and defaults missing server status to active', async () => {
    const closedBatch: Batch = {
      ...BATCH,
      id: 'b-closed',
      status: 'closed',
      updated_at: '2026-12-28T10:00:00.000Z',
    }
    const legacyServerBatch = {
      id: 'b-legacy',
      farm_id: 'f-1',
      name: 'Legacy Server Batch',
      species: 'chicken',
      egg_count: 50,
      set_date: '2026-12-01',
      hatched_count: 40,
      updated_at: '2026-12-28T10:01:00+00:00',
      deleted: false,
    }
    await putWithOutbox('batches', closedBatch)

    mockUpsert.mockResolvedValueOnce({ error: null })
    mockSelect.mockImplementation(async (state: { table: string }) => {
      if (state.table === 'batches') {
        return {
          data: [
            { ...closedBatch, updated_at: '2026-12-28T10:00:05+00:00' },
            legacyServerBatch,
          ],
          error: null,
        }
      }
      return { data: [], error: null }
    })

    const res = await syncNow()
    expect(res.failed).toEqual([])
    expect(mockUpsert).toHaveBeenCalledWith(
      'batches',
      expect.objectContaining({ id: 'b-closed', status: 'closed' }),
      { onConflict: 'id' },
    )

    const stored = await getAll('batches')
    expect(stored.find((b) => b.id === 'b-closed')?.status).toBe('closed')
    expect(stored.find((b) => b.id === 'b-legacy')?.status).toBe('active')
  })
})
