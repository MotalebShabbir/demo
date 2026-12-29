import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SyncResult } from '../sync/sync.ts'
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
  count: vi.fn(async (store: string) => getStore(store).size),
  delete: vi.fn(async (store: string, key: string | number) => {
    getStore(store).delete(key)
  }),
  transaction: vi.fn(() => {
    const snapshot = new Map(
      [...stores.entries()].map(([k, v]) => [k, new Map(v)]),
    )
    const prevSeq = outboxSeq
    let aborted = false
    let resolveDone!: () => void
    let rejectDone!: (err: unknown) => void
    const done = new Promise<void>((resolve, reject) => {
      resolveDone = resolve
      rejectDone = reject
    })
    const finishSoon = () => {
      queueMicrotask(() => {
        if (aborted) rejectDone(new Error('Aborted'))
        else resolveDone()
      })
    }
    return {
      objectStore: (name: string) => ({
        count: async () => getStore(name).size,
        put: async (value: Record<string, unknown>) => {
          const key = keyFor(name, value)
          getStore(name).set(key, structuredClone(value))
          finishSoon()
          return key
        },
        add: async (value: Record<string, unknown>) => {
          outboxSeq += 1
          const entry = { ...structuredClone(value), seq: outboxSeq }
          getStore(name).set(outboxSeq, entry)
          finishSoon()
          return outboxSeq
        },
      }),
      abort: () => {
        aborted = true
        stores.clear()
        for (const [k, v] of snapshot.entries()) stores.set(k, v)
        outboxSeq = prevSeq
        rejectDone(new Error('Aborted'))
      },
      done,
    }
  }),
  close: vi.fn(),
}

vi.mock('idb', () => ({
  openDB: vi.fn(async () => mockDb),
}))

let mockSessionUser: { id: string } | null = { id: 'u-1' }
let mockServerRows: Record<string, Array<{ id: string }>> = {}
let mockServerError: { message: string } | null = null
const mockSyncNow = vi.fn<() => Promise<SyncResult>>(async () => ({
  ran: true,
  pushed: 0,
  pulled: 0,
  failed: [],
}))

vi.mock('../lib/supabase.ts', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: mockSessionUser ? { user: mockSessionUser } : null },
        error: null,
      })),
    },
    from: vi.fn((table: string) => ({
      select: () => ({
        eq: () => ({
          limit: async () => ({
            data: mockServerError ? null : (mockServerRows[table] ?? []),
            error: mockServerError,
          }),
        }),
      }),
    })),
  },
}))

vi.mock('../sync/sync.ts', () => ({
  syncNow: () => mockSyncNow(),
  waitForSync: vi.fn(async () => {}),
}))

const OLD_FARM = '11111111-1111-4111-8111-111111111111'
const NEW_FARM = '22222222-2222-4222-8222-222222222222'
const B_ID = '33333333-3333-4333-8333-333333333333'
const B_DEL_ID = '33333333-3333-4333-8333-333333333334'
const TX_ORIG_ID = '44444444-4444-4444-8444-444444444444'
const TX_REV_ID = '55555555-5555-4555-8555-555555555555'
const BR_ID = '66666666-6666-4666-8666-666666666666'
const MR_ID = '77777777-7777-4777-8777-777777777777'

function makeValidData() {
  const batches: Batch[] = [
    {
      id: B_ID,
      farm_id: OLD_FARM,
      name: 'Batch 1',
      species: 'chicken',
      egg_count: 100,
      set_date: '2026-12-08',
      hatched_count: 80,
      status: 'active',
      updated_at: '2026-12-08T10:00:00Z',
      deleted: false,
    },
    {
      id: B_DEL_ID,
      farm_id: OLD_FARM,
      name: 'Deleted Batch',
      species: 'quail',
      egg_count: 50,
      set_date: '2026-12-01',
      hatched_count: null,
      status: 'active',
      updated_at: '2026-12-02T10:00:00Z',
      deleted: true,
    },
  ]
  const txOrig: Transaction = {
    id: TX_ORIG_ID,
    farm_id: OLD_FARM,
    date: '2026-12-10',
    description: 'Feed',
    type: 'expense',
    amount: 500.5,
    is_asset: false,
    batch_id: B_ID,
    reverses_id: null,
    group_id: null,
    updated_at: '2026-12-10T10:00:00Z',
    deleted: false,
  }
  const txRev: Transaction = {
    ...txOrig,
    id: TX_REV_ID,
    description: 'Reversal: Feed',
    reverses_id: TX_ORIG_ID,
    group_id: null,
    updated_at: '2026-12-11T10:00:00Z',
  }
  const brooders: Brooder[] = [
    {
      id: BR_ID,
      farm_id: OLD_FARM,
      name: 'Brooder A',
      batch_id: B_DEL_ID,
      batch_name: 'Deleted Batch',
      watts: 200,
      hours: 24,
      chicks: 40,
      updated_at: '2026-12-12T10:00:00Z',
      deleted: false,
    },
  ]
  const meter_readings: MeterReading[] = [
    {
      id: MR_ID,
      farm_id: OLD_FARM,
      at: '2026-12-12T08:30:45',
      kwh: 120.5,
      rate: 8.93,
      rate_mode: 'fixed',
      mode: 'shared',
      snapshot: [
        {
          id: BR_ID,
          name: 'Brooder A',
          batch_id: B_DEL_ID,
          batch_name: 'Deleted Batch',
          watts: 200,
          hours: 24,
          chicks: 40,
        },
      ],
      updated_at: '2026-12-12T08:30:45Z',
      deleted: false,
    },
  ]
  const power_settings: PowerSettings[] = [
    {
      id: OLD_FARM,
      farm_id: OLD_FARM,
      rate: 9.25,
      meter_mode: 'farm',
      rate_mode: 'fixed',
      updated_at: '2026-12-12T08:00:00Z',
      deleted: false,
    },
  ]
  return {
    batches,
    // Intentionally place reversal before original to test validation & ordering
    transactions: [txRev, txOrig],
    brooders,
    meter_readings,
    power_settings,
  }
}

describe('E1 backup export, validation, and restore', () => {
  beforeEach(() => {
    stores.clear()
    outboxSeq = 0
    mockSessionUser = { id: 'u-1' }
    mockServerRows = {}
    mockServerError = null
    mockSyncNow.mockReset()
    mockSyncNow.mockResolvedValue({ ran: true, pushed: 0, pulled: 0, failed: [] })
    vi.stubGlobal('navigator', { onLine: true })
  })

  it('builds backup with version, date, and all 5 tables including deleted rows', async () => {
    const { buildBackupFile, prepareExport } = await import('./backup.ts')
    const { put } = await import('../data/db.ts')
    const data = makeValidData()

    for (const row of data.batches) await put('batches', row)
    for (const row of data.transactions) await put('transactions', row)
    for (const row of data.brooders) await put('brooders', row)
    for (const row of data.meter_readings) await put('meter_readings', row)
    for (const row of data.power_settings) await put('power_settings', row)

    const result = await prepareExport()
    expect(mockSyncNow).toHaveBeenCalledTimes(1)
    expect(result.warnings).toEqual([])
    expect(result.backup.version).toBe(1)
    expect(result.backup.exported_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(result.backup.data.batches).toHaveLength(2)
    expect(result.backup.data.batches.some((b) => b.deleted)).toBe(true)
    expect(result.backup.data.transactions).toHaveLength(2)
    expect(result.backup.data.brooders).toHaveLength(1)
    expect(result.backup.data.meter_readings).toHaveLength(1)
    expect(result.backup.data.power_settings).toHaveLength(1)

    const custom = buildBackupFile(data, '2026-12-28T10:00')
    expect(custom.exported_at).toBe('2026-12-28T10:00')
  })

  it('warns during export when offline or when pending entries remain', async () => {
    const { prepareExport } = await import('./backup.ts')
    const { enqueue } = await import('../data/outbox.ts')
    const data = makeValidData()

    await enqueue('batches', data.batches[0])
    vi.stubGlobal('navigator', { onLine: false })

    const result = await prepareExport()
    expect(mockSyncNow).not.toHaveBeenCalled()
    expect(result.warnings.some((w) => w.toLowerCase().includes('offline'))).toBe(true)
    expect(result.warnings.some((w) => w.toLowerCase().includes('pending'))).toBe(true)
  })

  it('warns during export when sync fails', async () => {
    const { prepareExport } = await import('./backup.ts')
    const { put } = await import('../data/db.ts')
    const data = makeValidData()
    for (const row of data.batches) await put('batches', row)
    mockSyncNow.mockResolvedValue({
      ran: true,
      pushed: 0,
      pulled: 0,
      failed: [],
      error: 'Network error',
    })

    const result = await prepareExport()
    expect(result.warnings).toEqual([
      'Sync failed (Network error). Local data will be exported.',
    ])
  })

  it('warns with reason during export when generated backup fails validateBackupJson', async () => {
    const { prepareExport } = await import('./backup.ts')
    const { put } = await import('../data/db.ts')
    const badTx: Transaction = {
      ...makeValidData().transactions[1],
      amount: 10.005,
    }
    await put('transactions', badTx)

    const result = await prepareExport()
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain('Backup validation failed:')
    expect(result.warnings[0]).toContain('invalid amount')
  })

  it('validates a complete backup file and normalizes meter reading timestamp', async () => {
    const { buildBackupFile, validateBackupJson } = await import('./backup.ts')
    const raw = JSON.stringify(buildBackupFile(makeValidData(), '2026-12-28T10:00'))

    const res = validateBackupJson(raw)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.counts).toEqual({
      batches: 2,
      transactions: 2,
      brooders: 1,
      meter_readings: 1,
      power_settings: 1,
    })
    expect(res.deletedCounts.batches).toBe(1)
    expect(res.backup.data.meter_readings[0].at).toBe('2026-12-12T08:30')
  })

  it('defaults missing rate_mode to fixed in old backups and rejects invalid rate_mode', async () => {
    const { buildBackupFile, validateBackupJson } = await import('./backup.ts')
    const data = makeValidData()
    const rawObj = JSON.parse(
      JSON.stringify(buildBackupFile(data, '2026-12-28T10:00')),
    ) as Record<string, unknown>
    const rawData = rawObj.data as Record<string, Array<Record<string, unknown>>>
    delete rawData.meter_readings[0].rate_mode
    delete rawData.power_settings[0].rate_mode

    const legacyRes = validateBackupJson(JSON.stringify(rawObj))
    expect(legacyRes.ok).toBe(true)
    if (legacyRes.ok) {
      expect(legacyRes.backup.data.meter_readings[0].rate_mode).toBe('fixed')
      expect(legacyRes.backup.data.power_settings[0].rate_mode).toBe('fixed')
    }

    rawData.meter_readings[0].rate_mode = 'auto'
    rawData.power_settings[0].rate_mode = 'auto'
    const autoRes = validateBackupJson(JSON.stringify(rawObj))
    expect(autoRes.ok).toBe(true)
    if (autoRes.ok) {
      expect(autoRes.backup.data.meter_readings[0].rate_mode).toBe('auto')
      expect(autoRes.backup.data.power_settings[0].rate_mode).toBe('auto')
    }

    rawData.meter_readings[0].rate_mode = 'slab'
    expect(validateBackupJson(JSON.stringify(rawObj)).ok).toBe(false)

    rawData.meter_readings[0].rate_mode = 'fixed'
    rawData.power_settings[0].rate_mode = 'slab'
    expect(validateBackupJson(JSON.stringify(rawObj)).ok).toBe(false)
  })

  it('defaults missing batch status to active in old backups, preserves closed, and rejects invalid status', async () => {
    const { buildBackupFile, validateBackupJson } = await import('./backup.ts')
    const data = makeValidData()
    const rawObj = JSON.parse(
      JSON.stringify(buildBackupFile(data, '2026-12-28T10:00')),
    ) as Record<string, unknown>
    const rawData = rawObj.data as Record<string, Array<Record<string, unknown>>>
    delete rawData.batches[0].status

    const legacyRes = validateBackupJson(JSON.stringify(rawObj))
    expect(legacyRes.ok).toBe(true)
    if (legacyRes.ok) {
      expect(legacyRes.backup.data.batches[0].status).toBe('active')
    }

    rawData.batches[0].status = 'closed'
    const closedRes = validateBackupJson(JSON.stringify(rawObj))
    expect(closedRes.ok).toBe(true)
    if (closedRes.ok) {
      expect(closedRes.backup.data.batches[0].status).toBe('closed')
    }

    rawData.batches[0].status = 'archived'
    expect(validateBackupJson(JSON.stringify(rawObj)).ok).toBe(false)
  })

  it('rejects invalid backup files before confirm/restore', async () => {
    const { buildBackupFile, validateBackupJson } = await import('./backup.ts')

    expect(validateBackupJson('{bad').ok).toBe(false)

    const wrongVer = { ...buildBackupFile(makeValidData()), version: 99 }
    expect(validateBackupJson(JSON.stringify(wrongVer)).ok).toBe(false)

    const empty = buildBackupFile({
      batches: [],
      transactions: [],
      brooders: [],
      meter_readings: [],
      power_settings: [],
    })
    expect(validateBackupJson(JSON.stringify(empty)).ok).toBe(false)

    const dupBatch = makeValidData()
    dupBatch.batches.push({ ...dupBatch.batches[0] })
    expect(validateBackupJson(JSON.stringify(buildBackupFile(dupBatch))).ok).toBe(false)

    const badTxAmt = makeValidData()
    badTxAmt.transactions[1].amount = 10.005
    expect(validateBackupJson(JSON.stringify(buildBackupFile(badTxAmt))).ok).toBe(false)

    const badReversal = makeValidData()
    badReversal.transactions[0].amount = 999
    expect(validateBackupJson(JSON.stringify(buildBackupFile(badReversal))).ok).toBe(false)

    const missingBatch = makeValidData()
    missingBatch.transactions[1].batch_id = '99999999-9999-4999-8999-999999999999'
    expect(validateBackupJson(JSON.stringify(buildBackupFile(missingBatch))).ok).toBe(false)

    const twoSettings = makeValidData()
    twoSettings.power_settings.push({
      ...twoSettings.power_settings[0],
      id: NEW_FARM,
    })
    expect(validateBackupJson(JSON.stringify(buildBackupFile(twoSettings))).ok).toBe(false)

    const badBrooder = makeValidData()
    badBrooder.brooders[0].hours = 25
    expect(validateBackupJson(JSON.stringify(buildBackupFile(badBrooder))).ok).toBe(false)
  })

  it('keeps all ids unchanged when restoring to the same farm', async () => {
    const { buildBackupFile, buildRestoreEntries, isDifferentFarmBackup } =
      await import('./backup.ts')
    const backup = buildBackupFile(makeValidData())
    expect(isDifferentFarmBackup(backup, OLD_FARM)).toBe(false)

    const entries = buildRestoreEntries(backup, OLD_FARM)

    expect(entries.map((e) => e.table)).toEqual([
      'batches',
      'batches',
      'transactions',
      'transactions',
      'brooders',
      'meter_readings',
      'power_settings',
    ])

    // Original transaction MUST appear before reversal transaction
    expect(entries[2].row.id).toBe(TX_ORIG_ID)
    expect(entries[3].row.id).toBe(TX_REV_ID)
    expect((entries[3].row as Transaction).reverses_id).toBe(TX_ORIG_ID)

    // All original ids and references kept
    expect(entries[0].row.id).toBe(B_ID)
    expect(entries[1].row.id).toBe(B_DEL_ID)
    expect((entries[2].row as Transaction).batch_id).toBe(B_ID)
    expect(entries[4].row.id).toBe(BR_ID)
    expect((entries[4].row as Brooder).batch_id).toBe(B_DEL_ID)
    expect(entries[5].row.id).toBe(MR_ID)
    expect((entries[5].row as MeterReading).snapshot[0].id).toBe(BR_ID)
    expect((entries[5].row as MeterReading).snapshot[0].batch_id).toBe(B_DEL_ID)
    expect((entries[5].row as MeterReading).at).toBe('2026-12-12T08:30')
    expect(entries[6].row.id).toBe(OLD_FARM)
    for (const entry of entries) {
      expect(entry.row.farm_id).toBe(OLD_FARM)
    }
  })

  it('assigns new ids and remaps all references when restoring to a different farm', async () => {
    const {
      buildBackupFile,
      buildRestoreEntries,
      isDifferentFarmBackup,
      validateBackupJson,
    } = await import('./backup.ts')
    const data = makeValidData()
    const ORPHAN_BR = '88888888-8888-4888-8888-888888888888'
    const ORPHAN_BATCH = '99999999-9999-4999-8999-999999999999'
    const MR_2_ID = '77777777-7777-4777-8777-777777777778'
    data.meter_readings.push({
      id: MR_2_ID,
      farm_id: OLD_FARM,
      at: '2026-12-13T08:30',
      kwh: 130,
      rate: 8.93,
      rate_mode: 'fixed',
      mode: 'shared',
      snapshot: [
        {
          id: ORPHAN_BR,
          name: 'Old Brooder',
          batch_id: ORPHAN_BATCH,
          batch_name: 'Old Batch',
          watts: 100,
          hours: 12,
          chicks: 10,
        },
      ],
      updated_at: '2026-12-13T08:30:00Z',
      deleted: false,
    })
    data.meter_readings[0].snapshot.push({
      id: ORPHAN_BR,
      name: 'Old Brooder',
      batch_id: ORPHAN_BATCH,
      batch_name: 'Old Batch',
      watts: 100,
      hours: 12,
      chicks: 10,
    })

    const backup = buildBackupFile(data)
    expect(isDifferentFarmBackup(backup, NEW_FARM)).toBe(true)

    const entries = buildRestoreEntries(backup, NEW_FARM)
    expect(entries.map((e) => e.table)).toEqual([
      'batches',
      'batches',
      'transactions',
      'transactions',
      'brooders',
      'meter_readings',
      'meter_readings',
      'power_settings',
    ])

    const b1 = entries[0].row as Batch
    const b2 = entries[1].row as Batch
    const txOrig = entries[2].row as Transaction
    const txRev = entries[3].row as Transaction
    const br = entries[4].row as Brooder
    const mr1 = entries[5].row as MeterReading
    const mr2 = entries[6].row as MeterReading
    const ps = entries[7].row as PowerSettings

    // Every row belongs to NEW_FARM and power_settings.id === NEW_FARM
    for (const entry of entries) {
      expect(entry.row.farm_id).toBe(NEW_FARM)
    }
    expect(ps.id).toBe(NEW_FARM)

    // All row ids changed from old ids
    expect(b1.id).not.toBe(B_ID)
    expect(b2.id).not.toBe(B_DEL_ID)
    expect(txOrig.id).not.toBe(TX_ORIG_ID)
    expect(txRev.id).not.toBe(TX_REV_ID)
    expect(br.id).not.toBe(BR_ID)
    expect(mr1.id).not.toBe(MR_ID)
    expect(mr2.id).not.toBe(MR_2_ID)

    // References remapped accurately
    expect(txOrig.reverses_id).toBeNull()
    expect(txOrig.batch_id).toBe(b1.id)
    expect(txRev.reverses_id).toBe(txOrig.id)
    expect(txRev.batch_id).toBe(b1.id)
    expect(br.batch_id).toBe(b2.id)
    expect(mr1.at).toBe('2026-12-12T08:30')
    expect(mr1.snapshot[0].id).toBe(br.id)
    expect(mr1.snapshot[0].batch_id).toBe(b2.id)

    // Orphan snapshot refs remapped consistently across readings without leaking old ids
    expect(mr1.snapshot[1].id).not.toBe(ORPHAN_BR)
    expect(mr1.snapshot[1].batch_id).not.toBe(ORPHAN_BATCH)
    expect(mr2.snapshot[0].id).toBe(mr1.snapshot[1].id)
    expect(mr2.snapshot[0].batch_id).toBe(mr1.snapshot[1].batch_id)

    // Re-built backup passes validateBackupJson cleanly
    const reserialized = buildBackupFile({
      batches: [b1, b2],
      transactions: [txOrig, txRev],
      brooders: [br],
      meter_readings: [mr1, mr2],
      power_settings: [ps],
    })
    expect(validateBackupJson(JSON.stringify(reserialized)).ok).toBe(true)
  })

  it('remaps group_id for another farm and keeps reversals in the same group', async () => {
    const { buildBackupFile, buildRestoreEntries } = await import('./backup.ts')
    const { validateBackupJson } = await import('./backupValidate.ts')
    const GROUP = '99999999-9999-4999-8999-999999999999'
    const data = makeValidData()
    data.transactions = data.transactions.map((t) => ({ ...t, group_id: GROUP }))
    const file = buildBackupFile(data, '2026-12-28T10:00:00')
    const result = validateBackupJson(JSON.stringify(file))
    expect(result.ok).toBe(true)

    const groups = buildRestoreEntries(file, NEW_FARM)
      .filter((e) => e.table === 'transactions')
      .map((e) => (e.row as Transaction).group_id)
    expect(new Set(groups).size).toBe(1)
    expect(groups[0]).not.toBe(GROUP)

    const same = buildRestoreEntries(file, OLD_FARM)
      .filter((e) => e.table === 'transactions')
      .map((e) => (e.row as Transaction).group_id)
    expect(same.every((g) => g === GROUP)).toBe(true)
  })

  it('allows restore only when online and empty locally and on server', async () => {
    const { checkOnlineEmptyAccount } = await import('../sync/backupCheck.ts')
    const { put } = await import('../data/db.ts')

    expect((await checkOnlineEmptyAccount(NEW_FARM)).ok).toBe(true)

    vi.stubGlobal('navigator', { onLine: false })
    expect((await checkOnlineEmptyAccount(NEW_FARM)).ok).toBe(false)
    vi.stubGlobal('navigator', { onLine: true })

    mockSessionUser = null
    expect((await checkOnlineEmptyAccount(NEW_FARM)).ok).toBe(false)
    mockSessionUser = { id: 'u-1' }

    mockServerRows = { batches: [{ id: B_ID }] }
    expect((await checkOnlineEmptyAccount(NEW_FARM)).ok).toBe(false)
    mockServerRows = {}

    mockServerError = { message: 'timeout' }
    const errRes = await checkOnlineEmptyAccount(NEW_FARM)
    expect(errRes.ok).toBe(false)
    mockServerError = null

    await put('batches', makeValidData().batches[0])
    expect((await checkOnlineEmptyAccount(NEW_FARM)).ok).toBe(false)
  })

  it('executes restore atomically into local stores and outbox in order with remapped ids for another farm, then syncs', async () => {
    const { buildBackupFile, executeRestore } = await import('./backup.ts')
    const { getAll } = await import('../data/db.ts')
    const { pending } = await import('../data/outbox.ts')

    const res = await executeRestore(buildBackupFile(makeValidData()), NEW_FARM)
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(7)
    expect(mockSyncNow).toHaveBeenCalledTimes(1)

    const outbox = await pending()
    expect(outbox.map((i) => i.table)).toEqual([
      'batches',
      'batches',
      'transactions',
      'transactions',
      'brooders',
      'meter_readings',
      'power_settings',
    ])

    const origTx = outbox[2].row as Transaction
    const revTx = outbox[3].row as Transaction
    expect(origTx.id).not.toBe(TX_ORIG_ID)
    expect(revTx.id).not.toBe(TX_REV_ID)
    expect(revTx.reverses_id).toBe(origTx.id)
    expect(origTx.batch_id).toBe(outbox[0].row.id)
    expect(outbox[6].row.id).toBe(NEW_FARM)

    const ps = await getAll('power_settings')
    expect(ps[0].id).toBe(NEW_FARM)
    expect(ps[0].farm_id).toBe(NEW_FARM)
  })

  it('executes restore keeping original ids when restoring to the same farm', async () => {
    const { buildBackupFile, executeRestore } = await import('./backup.ts')
    const { pending } = await import('../data/outbox.ts')

    const res = await executeRestore(buildBackupFile(makeValidData()), OLD_FARM)
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(7)

    const outbox = await pending()
    expect(outbox.map((i) => `${i.table}:${i.row.id}`)).toEqual([
      `batches:${B_ID}`,
      `batches:${B_DEL_ID}`,
      `transactions:${TX_ORIG_ID}`,
      `transactions:${TX_REV_ID}`,
      `brooders:${BR_ID}`,
      `meter_readings:${MR_ID}`,
      `power_settings:${OLD_FARM}`,
    ])
  })
})
