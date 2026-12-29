import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Transaction } from '../types.ts'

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
  for (const [k, v] of source.entries()) {
    copy.set(k, structuredClone(v))
  }
  return copy
}

function keyFor(store: string, value: Record<string, unknown>): string | number {
  if (store === 'meta') return String(value.key)
  if (store === 'outbox') return Number(value.seq)
  return String(value.id)
}

function createTransaction(names: string[], _mode?: string) {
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
    for (const [name, data] of staged.entries()) {
      stores.set(name, data)
    }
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
  getAll: vi.fn(async (store: string) => {
    await txQueue
    return [...getStore(store).values()].map((item) => structuredClone(item))
  }),
  transaction: vi.fn((names: string[], mode?: string) =>
    createTransaction(names, mode),
  ),
  close: vi.fn(),
}

vi.mock('idb', () => ({
  openDB: vi.fn(async () => mockDb),
}))

const { clearAll } = await import('./db.ts')
const { pending } = await import('./outbox.ts')
const { listBatches, recordBatchHatch, saveBatch, setBatchStatus } = await import(
  './batchRepo.ts'
)
const {
  listTransactions,
  reverseTransaction,
  reverseTransactionGroup,
  saveSplitTransaction,
  saveTransaction,
} = await import(
  './transactionRepo.ts'
)

describe('batchRepo', () => {
  beforeEach(async () => {
    stores.clear()
    outboxSeq = 0
    failNextOutboxAdd = false
    txQueue = Promise.resolve()
    vi.clearAllMocks()
    await clearAll()
    vi.clearAllMocks()
  })

  it('saves and lists batches and writes outbox in the same transaction', async () => {
    const saved = await saveBatch({
      farm_id: 'f-1',
      name: '  Batch A  ',
      species: 'chicken',
      egg_count: 100,
      set_date: '2026-12-08',
    })

    expect(saved.name).toBe('Batch A')
    expect(saved.hatched_count).toBeNull()
    expect(saved.status).toBe('active')
    expect(saved.deleted).toBe(false)
    expect(mockDb.transaction).toHaveBeenCalledTimes(1)
    expect(mockDb.transaction).toHaveBeenCalledWith(
      ['batches', 'outbox'],
      'readwrite',
    )

    const items = await pending()
    expect(items).toHaveLength(1)
    expect(items[0].table).toBe('batches')
    expect(items[0].row).toEqual(saved)

    expect(await listBatches()).toEqual([saved])
  })

  it('updates hatched count, hides deleted batches, and sorts newest first', async () => {
    const older = await saveBatch({
      farm_id: 'f-1',
      name: 'Older',
      species: 'quail',
      egg_count: 50,
      set_date: '2026-12-01',
    })
    const newer = await saveBatch({
      farm_id: 'f-1',
      name: 'Newer',
      species: 'duck',
      egg_count: 40,
      set_date: '2026-12-10',
    })
    await saveBatch({ ...older, hatched_count: 45 })
    await saveBatch({ ...newer, deleted: true })

    const active = await listBatches()
    expect(active).toHaveLength(1)
    expect(active[0].hatched_count).toBe(45)
  })

  it('validates batch fields and rolls back if outbox write fails', async () => {
    await expect(
      saveBatch({
        farm_id: 'f-1',
        name: '   ',
        species: 'chicken',
        egg_count: 10,
        set_date: '2026-12-08',
      }),
    ).rejects.toThrow('Batch name is required')

    await expect(
      saveBatch({
        farm_id: 'f-1',
        name: 'Bad Eggs',
        species: 'chicken',
        egg_count: 0,
        set_date: '2026-12-08',
      }),
    ).rejects.toThrow('Egg count must be a positive whole number')

    await expect(
      saveBatch({
        farm_id: 'f-1',
        name: 'Too Many Eggs',
        species: 'chicken',
        egg_count: 100001,
        set_date: '2026-12-08',
      }),
    ).rejects.toThrow('Egg count cannot exceed 1,00,000')

    await expect(
      saveBatch({
        farm_id: 'f-1',
        name: 'Bad Hatch',
        species: 'chicken',
        egg_count: 10,
        set_date: '2026-12-08',
        hatched_count: 11,
      }),
    ).rejects.toThrow('Hatched count must be between 0 and egg count')

    failNextOutboxAdd = true
    await expect(
      saveBatch({
        farm_id: 'f-1',
        name: 'Rollback Batch',
        species: 'chicken',
        egg_count: 20,
        set_date: '2026-12-08',
      }),
    ).rejects.toThrow('QuotaExceededError')

    expect(await listBatches()).toEqual([])
    expect(await pending()).toEqual([])
  })

  it('accepts egg_count up to 100000', async () => {
    const maxBatch = await saveBatch({
      farm_id: 'f-1',
      name: 'Max Eggs',
      species: 'chicken',
      egg_count: 100000,
      set_date: '2026-12-08',
    })
    expect(maxBatch.egg_count).toBe(100000)
  })

  it('recordBatchHatch merges hatched_count onto latest stored batch', async () => {
    const original = await saveBatch({
      farm_id: 'f-1',
      name: 'Old Name',
      species: 'chicken',
      egg_count: 100,
      set_date: '2026-12-08',
    })

    // Simulate a newer version pulled by sync while BatchDetail stayed open
    getStore('batches').set(original.id, {
      ...original,
      name: 'Synced Name',
      egg_count: 90,
      updated_at: '2026-12-27T12:00:00.000Z',
    })

    await expect(recordBatchHatch(original.id, 95)).rejects.toThrow(
      'Hatched count must be between 0 and egg count',
    )

    const updated = await recordBatchHatch(original.id, 80)
    expect(updated.name).toBe('Synced Name')
    expect(updated.egg_count).toBe(90)
    expect(updated.hatched_count).toBe(80)

    // Soft-deleted batch cannot be updated
    getStore('batches').set(original.id, { ...updated, deleted: true })
    await expect(recordBatchHatch(original.id, 70)).rejects.toThrow(
      'Batch not found',
    )
  })

  it('defaults legacy rows without status to active, toggles via setBatchStatus, and keeps closed on hatch save', async () => {
    const legacy = await saveBatch({
      farm_id: 'f-1',
      name: 'Legacy Batch',
      species: 'chicken',
      egg_count: 100,
      set_date: '2026-12-08',
    })
    const withoutStatus = { ...legacy } as Record<string, unknown>
    delete withoutStatus.status
    getStore('batches').set(legacy.id, withoutStatus)

    const loaded = await listBatches()
    expect(loaded[0].status).toBe('active')

    await expect(
      setBatchStatus(legacy.id, 'archived' as 'closed'),
    ).rejects.toThrow('Invalid batch status')

    const closed = await setBatchStatus(legacy.id, 'closed')
    expect(closed.status).toBe('closed')
    expect((await listBatches())[0].status).toBe('closed')

    // Recording hatched_count on a closed batch must NOT revert it to active
    const hatched = await recordBatchHatch(legacy.id, 88)
    expect(hatched.hatched_count).toBe(88)
    expect(hatched.status).toBe('closed')
    expect((await listBatches())[0].status).toBe('closed')

    // Reopening explicitly via setBatchStatus restores active
    const reopened = await setBatchStatus(legacy.id, 'active')
    expect(reopened.status).toBe('active')

    // If sync marked the batch closed before local hatch save, hatch save preserves closed
    getStore('batches').set(legacy.id, {
      ...reopened,
      status: 'closed',
      updated_at: '2026-12-28T10:00:00.000Z',
    })
    const hatchedAfterSync = await recordBatchHatch(legacy.id, 90)
    expect(hatchedAfterSync.hatched_count).toBe(90)
    expect(hatchedAfterSync.status).toBe('closed')

    // Soft-deleted batch cannot be toggled
    getStore('batches').set(legacy.id, { ...hatchedAfterSync, deleted: true })
    await expect(setBatchStatus(legacy.id, 'active')).rejects.toThrow(
      'Batch not found',
    )
  })
})

describe('transactionRepo', () => {
  beforeEach(async () => {
    stores.clear()
    outboxSeq = 0
    failNextOutboxAdd = false
    txQueue = Promise.resolve()
    vi.clearAllMocks()
    await clearAll()
    vi.clearAllMocks()
  })

  it('saves atomically with outbox and filters listTransactions inclusively', async () => {
    const t1 = await saveTransaction({
      farm_id: 'f-1',
      date: '2026-12-01',
      description: 'Opening cash',
      type: 'opening',
      amount: 10000,
    })
    const t2 = await saveTransaction({
      farm_id: 'f-1',
      date: '2026-12-10',
      description: 'Feed',
      type: 'expense',
      amount: 1500,
      is_asset: false,
      batch_id: 'b-1',
    })
    const t3 = await saveTransaction({
      farm_id: 'f-1',
      date: '2026-12-20',
      description: 'Chick sale',
      type: 'income',
      amount: 5000,
    })

    expect(mockDb.transaction).toHaveBeenCalledTimes(3)
    expect(mockDb.transaction).toHaveBeenNthCalledWith(
      1,
      ['transactions', 'outbox'],
      'readwrite',
    )

    expect(await listTransactions('2026-12-01', '2026-12-10')).toEqual([t2, t1])
    expect(await listTransactions('2026-12-10', '2026-12-20')).toEqual([t3, t2])
    expect(await listTransactions('2026-12-10')).toEqual([t3, t2])
    expect(await listTransactions(undefined, '2026-12-10')).toEqual([t2, t1])
    expect(await pending()).toHaveLength(3)
  })

  it('rejects invalid entries, modifications, and rolls back on outbox failure', async () => {
    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-08',
        description: ' ',
        type: 'income',
        amount: 100,
      }),
    ).rejects.toThrow('Description is required')

    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-08',
        description: 'Zero',
        type: 'income',
        amount: 0,
      }),
    ).rejects.toThrow('Amount must be greater than 0')

    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-08',
        description: 'Sub-paisa',
        type: 'income',
        amount: 0.004,
      }),
    ).rejects.toThrow('Amount can have at most 2 decimal places')

    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-08',
        description: 'Three decimals',
        type: 'income',
        amount: 10.005,
      }),
    ).rejects.toThrow('Amount can have at most 2 decimal places')

    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-08',
        description: 'Too large',
        type: 'income',
        amount: 1e13,
      }),
    ).rejects.toThrow('Amount is too large')

    const validDecimal = await saveTransaction({
      farm_id: 'f-1',
      date: '2026-12-08',
      description: 'Valid decimal',
      type: 'income',
      amount: 10.05,
    })
    expect(validDecimal.amount).toBe(10.05)

    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-08',
        description: 'Invalid asset',
        type: 'income',
        amount: 100,
        is_asset: true,
      }),
    ).rejects.toThrow('Only expense entries can be marked as asset')

    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-08',
        description: 'Direct reversal',
        type: 'expense',
        amount: 100,
        reverses_id: 'orig-1',
        group_id: null,
      }),
    ).rejects.toThrow('Use reverseTransaction to create a reversal')

    const saved = await saveTransaction({
      farm_id: 'f-1',
      date: '2026-12-08',
      description: 'Original',
      type: 'expense',
      amount: 200,
    })

    await expect(
      saveTransaction({ ...saved, amount: 999 }),
    ).rejects.toThrow('Transactions cannot be modified')

    failNextOutboxAdd = true
    await expect(
      saveTransaction({
        farm_id: 'f-1',
        date: '2026-12-09',
        description: 'Rollback tx',
        type: 'expense',
        amount: 300,
      }),
    ).rejects.toThrow('QuotaExceededError')

    const remaining = await listTransactions()
    expect(remaining).toHaveLength(2)
    expect(remaining).toEqual(expect.arrayContaining([saved, validDecimal]))
    expect(await pending()).toHaveLength(2)
  })

  it('reverses once atomically and blocks second reversal and reversal of a reversal', async () => {
    const original = await saveTransaction({
      farm_id: 'f-1',
      date: '2026-12-08',
      description: 'Incubator bulb',
      type: 'expense',
      amount: 450,
      is_asset: true,
      batch_id: 'b-1',
    })

    vi.clearAllMocks()
    const reversal = await reverseTransaction(original)

    expect(mockDb.transaction).toHaveBeenCalledTimes(1)
    expect(mockDb.transaction).toHaveBeenCalledWith(
      ['transactions', 'outbox'],
      'readwrite',
    )
    expect(reversal).toMatchObject({
      farm_id: original.farm_id,
      date: original.date,
      description: 'Reversal: Incubator bulb',
      type: original.type,
      amount: original.amount,
      is_asset: original.is_asset,
      batch_id: original.batch_id,
      reverses_id: original.id,
      group_id: null,
      deleted: false,
    })
    expect(reversal.id).not.toBe(original.id)

    // Second reversal blocked
    await expect(reverseTransaction(original)).rejects.toThrow(
      'Transaction has already been reversed',
    )

    // Reversal of a reversal blocked (normal and tampered copy)
    await expect(reverseTransaction(reversal)).rejects.toThrow(
      'Cannot reverse a reversal transaction',
    )
    await expect(
      reverseTransaction({ ...reversal, reverses_id: null }),
    ).rejects.toThrow('Cannot reverse a reversal transaction')

    const allTx = await listTransactions()
    const outboxItems = await pending()
    expect(allTx).toHaveLength(2)
    expect(outboxItems).toHaveLength(2)
    expect(outboxItems[1].row).toEqual(reversal)
  })

  it('allows only one reversal under concurrent calls', async () => {
    const original = await saveTransaction({
      farm_id: 'f-1',
      date: '2026-12-08',
      description: 'Feed bag',
      type: 'expense',
      amount: 800,
    })

    const results = await Promise.allSettled([
      reverseTransaction(original),
      reverseTransaction(original),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(await listTransactions()).toHaveLength(2)
    expect(await pending()).toHaveLength(2)
  })

  it('rejects reversing a missing transaction', async () => {
    const missing: Transaction = {
      id: 'missing-id',
      farm_id: 'f-1',
      date: '2026-12-08',
      description: 'Ghost',
      type: 'expense',
      amount: 100,
      is_asset: false,
      batch_id: null,
      reverses_id: null,
      group_id: null,
      updated_at: '2026-12-08T00:00:00Z',
      deleted: false,
    }

    await expect(reverseTransaction(missing)).rejects.toThrow(
      'Original transaction not found',
    )
  })
})

describe('split entries', () => {
  beforeEach(async () => {
    stores.clear()
    outboxSeq = 0
    failNextOutboxAdd = false
    txQueue = Promise.resolve()
    await clearAll()
  })

  const input = {
    farm_id: 'f-1',
    date: '2026-12-08',
    description: 'Feed',
    type: 'expense' as const,
    amount: 100,
    splits: [
      { batch_id: 'a', amount: 33.34 },
      { batch_id: 'b', amount: 33.33 },
      { batch_id: 'c', amount: 33.33 },
    ],
  }

  it('saves one row per batch with a shared group_id and outbox entries', async () => {
    const rows = await saveSplitTransaction(input)
    expect(rows.map((r) => r.amount)).toEqual([33.34, 33.33, 33.33])
    expect(new Set(rows.map((r) => r.group_id)).size).toBe(1)
    expect(await listTransactions()).toHaveLength(3)
    expect(await pending()).toHaveLength(3)
  })

  it('writes nothing when the shares do not add up', async () => {
    await expect(
      saveSplitTransaction({ ...input, amount: 101 }),
    ).rejects.toThrow('must equal the total')
    expect(await listTransactions()).toHaveLength(0)
    expect(await pending()).toHaveLength(0)
  })

  it('writes nothing when the outbox write fails', async () => {
    failNextOutboxAdd = true
    await expect(saveSplitTransaction(input)).rejects.toThrow()
    expect(await listTransactions()).toHaveLength(0)
    expect(await pending()).toHaveLength(0)
  })

  it('reverses the whole group once, and never a single share', async () => {
    const [first, second] = await saveSplitTransaction(input)
    await expect(reverseTransaction(first)).rejects.toThrow('as a group')

    const results = await Promise.allSettled([
      reverseTransactionGroup(first),
      reverseTransactionGroup(second),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)

    const all = await listTransactions()
    const reversals = all.filter((r) => r.reverses_id !== null)
    expect(reversals).toHaveLength(3)
    expect(reversals.every((r) => r.group_id === first.group_id)).toBe(true)
    expect(await pending()).toHaveLength(6)
    await expect(reverseTransactionGroup(reversals[0])).rejects.toThrow(
      'reversal',
    )
  })
})
