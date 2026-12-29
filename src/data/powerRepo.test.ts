import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Batch } from '../types.ts'

type StoreData = Map<string | number, Record<string, unknown>>

const stores = new Map<string, StoreData>()
let outboxSeq = 0
let failNextOutboxAdd = false
let txQueue: Promise<void> = Promise.resolve()

function getStore(name: string): StoreData {
  let s = stores.get(name)
  if (!s) {
    s = new Map()
    stores.set(name, s)
  }
  return s
}

function cloneMap(source: StoreData): StoreData {
  const copy: StoreData = new Map()
  for (const [k, v] of source.entries()) copy.set(k, structuredClone(v))
  return copy
}

function keyFor(store: string, value: Record<string, unknown>): string | number {
  if (store === 'meta') return String(value.key)
  if (store === 'outbox') return Number(value.seq)
  return String(value.id)
}

function createTransaction(names: string[]) {
  const staged = new Map<string, StoreData>()
  const stagedSeq = { value: outboxSeq }
  let aborted = false
  let settled = false
  let rejectDone!: (err: unknown) => void
  let resolveDone!: () => void
  let releaseLock!: () => void

  const ready = txQueue
  txQueue = new Promise<void>((resolve) => {
    releaseLock = resolve
  })
  const done = new Promise<void>((resolve, reject) => {
    resolveDone = resolve
    rejectDone = reject
  })

  function ensureStaged(name: string): StoreData {
    if (!names.includes(name)) throw new Error(`Store ${name} not in tx`)
    let s = staged.get(name)
    if (!s) {
      s = cloneMap(getStore(name))
      staged.set(name, s)
    }
    return s
  }

  function finishError(err: unknown) {
    if (settled) return
    settled = true
    aborted = true
    rejectDone(err)
    releaseLock()
  }

  function commitIfReady() {
    if (settled || aborted) return
    settled = true
    for (const [name, data] of staged.entries()) stores.set(name, data)
    outboxSeq = stagedSeq.value
    resolveDone()
    releaseLock()
  }

  let pendingOps = 0
  let scheduleCommit = false
  function track<T>(work: () => Promise<T>): Promise<T> {
    pendingOps += 1
    return ready
      .then(() => {
        if (aborted) throw new Error('Transaction aborted')
        return work()
      })
      .then(
        (result) => {
          pendingOps -= 1
          if (pendingOps === 0 && scheduleCommit) {
            queueMicrotask(() => {
              if (pendingOps === 0) commitIfReady()
            })
          }
          return result
        },
        (err: unknown) => {
          pendingOps -= 1
          finishError(err)
          throw err
        },
      )
  }

  return {
    objectStore: (name: string) => ({
      get: (key: string | number) =>
        track(async () => {
          const item = ensureStaged(name).get(key)
          return item ? structuredClone(item) : undefined
        }),
      getAll: () =>
        track(async () =>
          [...ensureStaged(name).values()].map((v) => structuredClone(v)),
        ),
      put: (value: Record<string, unknown>) => {
        scheduleCommit = true
        return track(async () => {
          const key = keyFor(name, value)
          ensureStaged(name).set(key, structuredClone(value))
          return key
        })
      },
      add: (value: Record<string, unknown>) => {
        scheduleCommit = true
        return track(async () => {
          if (name === 'outbox' && failNextOutboxAdd) {
            failNextOutboxAdd = false
            throw new Error('QuotaExceededError')
          }
          if (name === 'outbox') {
            stagedSeq.value += 1
            const seq = stagedSeq.value
            ensureStaged(name).set(seq, { ...structuredClone(value), seq })
            return seq
          }
          const key = keyFor(name, value)
          ensureStaged(name).set(key, structuredClone(value))
          return key
        })
      },
      clear: () => {
        scheduleCommit = true
        return track(async () => {
          ensureStaged(name).clear()
        })
      },
    }),
    abort: () => finishError(new DOMException('Aborted', 'AbortError')),
    done,
  }
}

const mockDb = {
  put: vi.fn(async (store: string, value: Record<string, unknown>) => {
    await txQueue
    const key = keyFor(store, value)
    getStore(store).set(key, structuredClone(value))
    return key
  }),
  getAll: vi.fn(async (store: string) => {
    await txQueue
    return [...getStore(store).values()].map((item) => structuredClone(item))
  }),
  transaction: vi.fn((names: string[]) => createTransaction(names)),
  close: vi.fn(),
}

vi.mock('idb', () => ({
  openDB: vi.fn(async () => mockDb),
}))

const { clearAll, getAll, put } = await import('./db.ts')
const { pending } = await import('./outbox.ts')
const {
  getPowerSettings,
  listBrooders,
  listReadings,
  removeBrooder,
  removeLastReading,
  saveBrooder,
  savePowerSettings,
  saveReading,
} = await import('./powerRepo.ts')

const BATCH_F1: Batch = {
  id: 'batch-1',
  farm_id: 'f-1',
  name: 'Batch 1',
  species: 'chicken',
  egg_count: 100,
  set_date: '2026-12-01',
  hatched_count: 80,
  status: 'active',
  updated_at: '2026-12-01T00:00:00Z',
  deleted: false,
}

const BATCH_F2: Batch = {
  ...BATCH_F1,
  id: 'batch-other',
  farm_id: 'f-2',
}

describe('powerRepo — brooders', () => {
  beforeEach(async () => {
    stores.clear()
    outboxSeq = 0
    failNextOutboxAdd = false
    txQueue = Promise.resolve()
    vi.clearAllMocks()
    await clearAll()
    vi.clearAllMocks()
  })

  it('saves, lists, and soft-deletes brooders atomically with outbox', async () => {
    await put('batches', BATCH_F1)
    vi.clearAllMocks()

    const b = await saveBrooder({
      farm_id: 'f-1',
      name: '  Brooder A  ',
      batch_id: 'batch-1',
      batch_name: '  Batch 1  ',
      watts: 200,
      hours: 24,
      chicks: 50,
    })

    expect(b.name).toBe('Brooder A')
    expect(b.batch_name).toBe('Batch 1')
    expect(b.deleted).toBe(false)
    expect(mockDb.transaction).toHaveBeenCalledTimes(1)
    expect(mockDb.transaction).toHaveBeenCalledWith(
      ['brooders', 'batches', 'outbox'],
      'readwrite',
    )
    expect(await listBrooders()).toEqual([b])

    const removed = await removeBrooder(b.id)
    expect(removed.deleted).toBe(true)
    expect(await listBrooders()).toEqual([])

    const raw = await getAll('brooders')
    expect(raw).toHaveLength(1)
    expect(raw[0].deleted).toBe(true)

    const items = await pending()
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ table: 'brooders', row: b })
    expect(items[1]).toMatchObject({ table: 'brooders', row: removed })
  })

  it('validates brooder fields, rejects cross-farm batch_id, and rolls back on outbox error', async () => {
    await put('batches', BATCH_F2)

    await expect(
      saveBrooder({ farm_id: 'f-1', name: ' ', batch_name: 'B', watts: 100, hours: 12, chicks: 10 }),
    ).rejects.toThrow('Brooder name is required')
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_name: ' ', watts: 100, hours: 12, chicks: 10 }),
    ).rejects.toThrow('Batch name is required')
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_name: 'B', watts: -1, hours: 12, chicks: 10 }),
    ).rejects.toThrow('Watts must be 0 or greater')
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_name: 'B', watts: 100, hours: 25, chicks: 10 }),
    ).rejects.toThrow('Hours per day must be between 0 and 24')
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_name: 'B', watts: 100, hours: -1, chicks: 10 }),
    ).rejects.toThrow('Hours per day must be between 0 and 24')
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_name: 'B', watts: 100, hours: 12, chicks: 1.5 }),
    ).rejects.toThrow('Chicks must be a non-negative whole number')
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_name: 'B', watts: 100, hours: 12, chicks: -2 }),
    ).rejects.toThrow('Chicks must be a non-negative whole number')
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_id: 'batch-other', batch_name: 'B', watts: 100, hours: 12, chicks: 10 }),
    ).rejects.toThrow('Batch must belong to the same farm')

    failNextOutboxAdd = true
    await expect(
      saveBrooder({ farm_id: 'f-1', name: 'A', batch_name: 'B', watts: 100, hours: 12, chicks: 10 }),
    ).rejects.toThrow('QuotaExceededError')

    expect(await listBrooders()).toEqual([])
    expect(await pending()).toEqual([])
    await expect(removeBrooder('missing')).rejects.toThrow('Brooder not found')
  })
})

describe('powerRepo — power settings', () => {
  beforeEach(async () => {
    stores.clear()
    outboxSeq = 0
    failNextOutboxAdd = false
    txQueue = Promise.resolve()
    vi.clearAllMocks()
    await clearAll()
    vi.clearAllMocks()
  })

  it('returns default rate 8.93, mode shared, and rate_mode fixed with id = farm_id when missing or deleted', async () => {
    const def = await getPowerSettings('f-1')
    expect(def).toMatchObject({
      id: 'f-1',
      farm_id: 'f-1',
      rate: 8.93,
      meter_mode: 'shared',
      rate_mode: 'fixed',
      deleted: false,
    })

    const saved = await savePowerSettings({
      farm_id: 'f-1',
      rate: 10.25,
      meter_mode: 'farm',
      rate_mode: 'auto',
    })
    expect(saved.id).toBe('f-1')
    expect(saved.rate_mode).toBe('auto')
    expect(await getPowerSettings('f-1')).toEqual(saved)
    expect(await pending()).toHaveLength(1)

    await savePowerSettings({
      farm_id: 'f-1',
      rate: 10.25,
      meter_mode: 'farm',
      deleted: true,
    })
    expect(await getPowerSettings('f-1')).toMatchObject({
      id: 'f-1',
      rate: 8.93,
      meter_mode: 'shared',
      rate_mode: 'fixed',
    })
  })

  it('normalizes legacy local settings and readings without rate_mode to fixed', async () => {
    await put('power_settings', {
      id: 'f-1',
      farm_id: 'f-1',
      rate: 9.1,
      meter_mode: 'farm',
      updated_at: '2026-12-01T00:00:00Z',
      deleted: false,
    } as unknown as Parameters<typeof put<'power_settings'>>[1])

    await put('meter_readings', {
      id: 'legacy-r1',
      farm_id: 'f-1',
      at: '2026-12-01T08:00',
      kwh: 100,
      rate: 9.1,
      mode: 'farm',
      snapshot: [],
      updated_at: '2026-12-01T08:00:00Z',
      deleted: false,
    } as unknown as Parameters<typeof put<'meter_readings'>>[1])

    expect((await getPowerSettings('f-1')).rate_mode).toBe('fixed')
    expect((await listReadings())[0].rate_mode).toBe('fixed')

    const edited = await saveReading({ id: 'legacy-r1', farm_id: 'f-1', at: '2026-12-01T08:00', kwh: 105 })
    expect(edited.rate_mode).toBe('fixed')
  })

  it('saves rate_mode on new readings and preserves it on edit', async () => {
    await saveBrooder({
      farm_id: 'f-1',
      name: 'A',
      batch_name: 'Batch A',
      watts: 200,
      hours: 24,
      chicks: 50,
    })
    await savePowerSettings({ farm_id: 'f-1', rate: 8.93, meter_mode: 'farm', rate_mode: 'auto' })
    const r1 = await saveReading({ farm_id: 'f-1', at: '2026-12-01T08:00', kwh: 100 })
    expect(r1.rate_mode).toBe('auto')

    await savePowerSettings({ farm_id: 'f-1', rate: 10, meter_mode: 'shared', rate_mode: 'fixed' })
    const r2 = await saveReading({ farm_id: 'f-1', at: '2026-12-02T08:00', kwh: 120 })
    expect(r2.rate_mode).toBe('fixed')

    const editedR1 = await saveReading({ id: r1.id, farm_id: 'f-1', at: r1.at, kwh: 102 })
    expect(editedR1.rate_mode).toBe('auto')
  })

  it('validates settings rate, mode, rate_mode, and matching id', async () => {
    await expect(
      savePowerSettings({ farm_id: 'f-1', rate: 0, meter_mode: 'shared' }),
    ).rejects.toThrow('Rate must be greater than 0')
    await expect(
      savePowerSettings({ farm_id: 'f-1', rate: -5, meter_mode: 'shared' }),
    ).rejects.toThrow('Rate must be greater than 0')
    await expect(
      savePowerSettings({ farm_id: 'f-1', id: 'other', rate: 8.93, meter_mode: 'shared' }),
    ).rejects.toThrow('Settings ID must match farm ID')
    await expect(
      savePowerSettings({
        farm_id: 'f-1',
        rate: 8.93,
        meter_mode: 'shared',
        rate_mode: 'invalid' as 'fixed',
      }),
    ).rejects.toThrow('Invalid rate mode')
  })
})

describe('powerRepo — meter readings', () => {
  beforeEach(async () => {
    stores.clear()
    outboxSeq = 0
    failNextOutboxAdd = false
    txQueue = Promise.resolve()
    vi.clearAllMocks()
    await clearAll()
    vi.clearAllMocks()
  })

  it('blocks the first reading without an active brooder', async () => {
    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-12-01T08:00', kwh: 100 }),
    ).rejects.toThrow('Add a brooder in Settings first.')

    const br = await saveBrooder({
      farm_id: 'f-1',
      name: 'Temp',
      batch_name: 'Temp',
      watts: 100,
      hours: 12,
      chicks: 10,
    })
    await removeBrooder(br.id)

    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-12-01T08:00', kwh: 100 }),
    ).rejects.toThrow('Add a brooder in Settings first.')
  })

  it('allows a subsequent reading with empty snapshot after all brooders are removed', async () => {
    const br = await saveBrooder({
      farm_id: 'f-1',
      name: 'A',
      batch_name: 'Batch A',
      watts: 200,
      hours: 24,
      chicks: 50,
    })
    await saveReading({ farm_id: 'f-1', at: '2026-12-01T08:00', kwh: 100 })
    await removeBrooder(br.id)

    const r2 = await saveReading({ farm_id: 'f-1', at: '2026-12-02T08:00', kwh: 105 })
    expect(r2.snapshot).toEqual([])
    expect(r2.kwh).toBe(105)
  })

  it('snapshots only active brooders, takes rate/mode from settings, and strips seconds from at', async () => {
    const active = await saveBrooder({
      farm_id: 'f-1',
      name: 'A',
      batch_name: 'Batch A',
      watts: 200,
      hours: 24,
      chicks: 50,
    })
    const deleted = await saveBrooder({
      farm_id: 'f-1',
      name: 'Old',
      batch_name: 'Old Batch',
      watts: 150,
      hours: 12,
      chicks: 20,
    })
    await removeBrooder(deleted.id)
    await saveBrooder({
      farm_id: 'f-2',
      name: 'Other Farm',
      batch_name: 'Other',
      watts: 300,
      hours: 24,
      chicks: 99,
    })

    // Default settings before saving any
    const r1 = await saveReading({
      farm_id: 'f-1',
      at: '2026-12-01T08:00:45',
      kwh: 100,
    })
    expect(r1.at).toBe('2026-12-01T08:00')
    expect(r1.rate).toBe(8.93)
    expect(r1.mode).toBe('shared')
    expect(r1.snapshot).toEqual([
      {
        id: active.id,
        name: 'A',
        batch_id: null,
        batch_name: 'Batch A',
        watts: 200,
        hours: 24,
        chicks: 50,
      },
    ])

    // Update settings and brooder, then take second reading
    await savePowerSettings({ farm_id: 'f-1', rate: 10.5, meter_mode: 'farm' })
    await saveBrooder({ ...active, watts: 300, chicks: 45 })

    const r2 = await saveReading({
      farm_id: 'f-1',
      at: '2026-12-03T08:00',
      kwh: 115,
    })
    expect(r2.rate).toBe(10.5)
    expect(r2.mode).toBe('farm')
    expect(r2.snapshot[0].watts).toBe(300)
    expect(r2.snapshot[0].chicks).toBe(45)

    // r1 snapshot and settings stay untouched
    const list = await listReadings()
    expect(list[0].rate).toBe(8.93)
    expect(list[0].mode).toBe('shared')
    expect(list[0].snapshot[0].watts).toBe(200)
  })

  it('enforces order, non-decreasing kWh, valid at, edit bounds, and atomic rollback', async () => {
    await saveBrooder({
      farm_id: 'f-1',
      name: 'A',
      batch_name: 'Batch A',
      watts: 200,
      hours: 24,
      chicks: 50,
    })
    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-02-30T08:00', kwh: 100 }),
    ).rejects.toThrow('Invalid reading date and time')
    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-12-01T08:00', kwh: -1 }),
    ).rejects.toThrow('Meter reading must be 0 or greater')

    const r1 = await saveReading({ farm_id: 'f-1', at: '2026-12-01T08:00', kwh: 100 })
    const r2 = await saveReading({ farm_id: 'f-1', at: '2026-12-02T08:00', kwh: 100 }) // equal allowed
    const r3 = await saveReading({ farm_id: 'f-1', at: '2026-12-03T08:00', kwh: 120 })

    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-12-03T08:00', kwh: 125 }),
    ).rejects.toThrow('Reading time must be after the last reading')
    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-12-02T12:00', kwh: 125 }),
    ).rejects.toThrow('Reading time must be after the last reading')
    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-12-04T08:00', kwh: 119 }),
    ).rejects.toThrow('Meter reading cannot be less than the previous reading')

    // Change settings & brooder before editing r2
    await savePowerSettings({ farm_id: 'f-1', rate: 15, meter_mode: 'farm' })
    await expect(
      saveReading({ id: r2.id, farm_id: 'f-1', at: '2026-12-99T00:00', kwh: 99 }),
    ).rejects.toThrow('Meter reading cannot be less than the previous reading')
    await expect(
      saveReading({ id: r2.id, farm_id: 'f-1', at: r2.at, kwh: 121 }),
    ).rejects.toThrow('Meter reading cannot be greater than the next reading')

    const edited = await saveReading({
      id: r2.id,
      farm_id: 'f-1',
      at: '2026-12-05T00:00',
      kwh: 110,
    })
    expect(edited.kwh).toBe(110)
    expect(edited.at).toBe(r2.at)
    expect(edited.rate).toBe(r2.rate)
    expect(edited.mode).toBe(r2.mode)
    expect(edited.snapshot).toEqual(r2.snapshot)
    expect(r1.kwh).toBe(100)
    expect(r3.kwh).toBe(120)

    const outboxBefore = (await pending()).length
    failNextOutboxAdd = true
    await expect(
      saveReading({ farm_id: 'f-1', at: '2026-12-04T08:00', kwh: 130 }),
    ).rejects.toThrow('QuotaExceededError')
    expect(await listReadings()).toHaveLength(3)
    expect(await pending()).toHaveLength(outboxBefore)
  })

  it('soft-deletes only the last reading atomically with outbox', async () => {
    await expect(removeLastReading()).rejects.toThrow('No readings to delete')

    await saveBrooder({
      farm_id: 'f-1',
      name: 'A',
      batch_name: 'Batch A',
      watts: 200,
      hours: 24,
      chicks: 50,
    })
    const r1 = await saveReading({ farm_id: 'f-1', at: '2026-12-01T08:00', kwh: 100 })
    const r2 = await saveReading({ farm_id: 'f-1', at: '2026-12-02T08:00', kwh: 110 })

    const removed = await removeLastReading()
    expect(removed.id).toBe(r2.id)
    expect(removed.deleted).toBe(true)

    expect(await listReadings()).toEqual([r1])
    const raw = await getAll('meter_readings')
    expect(raw.find((r) => r.id === r2.id)?.deleted).toBe(true)

    await expect(
      saveReading({ id: r2.id, farm_id: 'f-1', at: r2.at, kwh: 112 }),
    ).rejects.toThrow('Reading not found')

    const items = await pending()
    expect(items[items.length - 1]).toMatchObject({
      table: 'meter_readings',
      row: removed,
    })
  })
})
