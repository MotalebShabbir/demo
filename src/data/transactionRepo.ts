import { addDays } from '../lib/dates.ts'
import { canEdit } from '../logic/edit.ts'
import { toPoisha, validateSplitShares } from '../logic/split.ts'
import type { SplitShareInput } from '../logic/split.ts'
import type { Transaction, TxType } from '../types.ts'
import { getAll, runManyWithOutbox, runWithOutbox } from './db.ts'

const VALID_TYPES = new Set<TxType>([
  'opening',
  'income',
  'loan_in',
  'loan_open',
  'deposit',
  'saving_out',
  'transfer',
  'expense',
  'saving',
  'insurance',
  'installment',
  'withdraw',
])

export type TransactionInput = Omit<
  Transaction,
  | 'id'
  | 'is_asset'
  | 'batch_id'
  | 'reverses_id'
  | 'group_id'
  | 'updated_at'
  | 'deleted'
> &
  Partial<
    Pick<
      Transaction,
      | 'id'
      | 'is_asset'
      | 'batch_id'
      | 'reverses_id'
      | 'group_id'
      | 'updated_at'
      | 'deleted'
    >
  >

export interface SplitTransactionInput {
  farm_id: string
  date: string
  description: string
  type: TxType
  amount: number
  is_asset?: boolean
  splits: SplitShareInput[]
}

function validateBaseFields(input: {
  farm_id: string
  date: string
  description: string
  type: TxType
  amount: number
  is_asset?: boolean
}) {
  const farm_id = input.farm_id.trim()
  if (!farm_id) throw new Error('Farm ID is required')

  const date = addDays(input.date, 0)

  const description = input.description.trim()
  if (!description) throw new Error('Description is required')

  if (!VALID_TYPES.has(input.type)) {
    throw new Error('Invalid transaction type')
  }

  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Amount must be greater than 0')
  }
  if (input.amount >= 1e12) {
    throw new Error('Amount is too large')
  }
  if (Number(input.amount.toFixed(2)) !== input.amount) {
    throw new Error('Amount can have at most 2 decimal places')
  }

  const is_asset = input.is_asset ?? false
  if (is_asset && input.type !== 'expense') {
    throw new Error('Only expense entries can be marked as asset')
  }

  return { farm_id, date, description, type: input.type, amount: input.amount, is_asset }
}

function validateTransaction(input: TransactionInput): Transaction {
  const base = validateBaseFields(input)

  if (input.reverses_id) {
    throw new Error('Use reverseTransaction to create a reversal')
  }

  if (input.group_id) {
    throw new Error('Use saveSplitTransaction to create split entries')
  }

  if (input.deleted) {
    throw new Error('Transactions cannot be deleted')
  }

  const batch_id = input.batch_id?.trim() || null

  return {
    id: input.id?.trim() || crypto.randomUUID(),
    ...base,
    batch_id,
    reverses_id: null,
    group_id: null,
    updated_at: input.updated_at?.trim() || new Date().toISOString(),
    deleted: false,
  }
}

type Tags = Pick<Transaction, 'category' | 'party' | 'account' | 'to_account' | 'loan_id' | 'loan'>

function tags(t: Tags): Tags {
  return {
    category: t.category?.trim().slice(0, 40) || null,
    party: t.party?.trim().slice(0, 80) || null,
    account: t.account ?? null,
    to_account: t.to_account ?? null,
    loan_id: t.loan_id ?? null,
    loan: t.loan ?? null,
  }
}

// Editing = reverse the old entry and add the corrected one in a single write.
function reversalsFor(existing: Transaction[], id: string): Transaction[] {
  const original = existing.find((row) => row.id === id)
  if (!original || original.deleted || !canEdit(original, existing)) {
    throw new Error('This entry can no longer be edited')
  }
  const targets = original.group_id
    ? existing.filter((r) => !r.reverses_id && r.group_id === original.group_id)
    : [original]
  const undone = new Set(existing.map((r) => r.reverses_id))
  if (existing.some((r) => r.loan_id === id && !r.reverses_id && !undone.has(r.id))) {
    throw new Error('This loan has payments, so it cannot be edited')
  }
  const now = new Date().toISOString()
  return targets.map((row) => buildReversalRow(row, now))
}

export async function saveTransaction(
  input: TransactionInput & Tags,
  replaces?: string,
): Promise<Transaction> {
  const record = { ...validateTransaction(input), ...tags(input) }
  if (record.type === 'transfer' ? !record.to_account || record.to_account === (record.account ?? 'cash') : record.to_account) {
    throw new Error('Choose two different accounts')
  }
  if (replaces) {
    await runManyWithOutbox('transactions', (existing) => [...reversalsFor(existing, replaces), record])
    return record
  }
  return runWithOutbox('transactions', (existing) => {
    if (existing.some((row) => row.id === record.id)) {
      throw new Error('Transactions cannot be modified')
    }
    return record
  })
}

export async function saveSplitTransaction(
  input: SplitTransactionInput & Tags,
  replaces?: string,
): Promise<Transaction[]> {
  const base = validateBaseFields(input)
  const totalPoisha = toPoisha(base.amount)
  if (totalPoisha === null) {
    throw new Error('Amount must be greater than 0')
  }
  const shares = validateSplitShares(totalPoisha, input.splits)
  const group_id = crypto.randomUUID()
  const updated_at = new Date().toISOString()

  const records: Transaction[] = shares.map((share) => ({
    id: crypto.randomUUID(),
    farm_id: base.farm_id,
    date: base.date,
    description: base.description,
    type: base.type,
    amount: share.amount,
    is_asset: base.is_asset,
    batch_id: share.batch_id,
    reverses_id: null,
    group_id,
    ...tags(input),
    updated_at,
    deleted: false,
  }))

  await runManyWithOutbox('transactions', (existing) =>
    replaces ? [...reversalsFor(existing, replaces), ...records] : records)
  return records
}

export async function listTransactions(
  from?: string,
  to?: string,
): Promise<Transaction[]> {
  const start = from ? addDays(from, 0) : undefined
  const end = to ? addDays(to, 0) : undefined
  const rows = await getAll('transactions')

  return rows
    .filter((row) => {
      if (row.deleted) return false
      if (start && row.date < start) return false
      if (end && row.date > end) return false
      return true
    })
    .map((row) => ({ ...row, group_id: row.group_id ?? null }))
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at),
    )
}

function buildReversalRow(original: Transaction, updatedAt: string): Transaction {
  return {
    id: crypto.randomUUID(),
    farm_id: original.farm_id,
    date: original.date,
    description: `Reversal: ${original.description.trim()}`,
    type: original.type,
    amount: original.amount,
    is_asset: original.is_asset,
    batch_id: original.batch_id,
    reverses_id: original.id,
    group_id: original.group_id ?? null,
    ...tags(original),
    updated_at: updatedAt,
    deleted: false,
  }
}

export async function reverseTransaction(t: Transaction): Promise<Transaction> {
  if (t.reverses_id !== null) {
    throw new Error('Cannot reverse a reversal transaction')
  }

  return runWithOutbox('transactions', (existing) => {
    const original = existing.find((row) => row.id === t.id)
    if (!original || original.deleted) {
      throw new Error('Original transaction not found')
    }
    if (original.reverses_id !== null) {
      throw new Error('Cannot reverse a reversal transaction')
    }
    if (original.group_id) {
      throw new Error('Split entry must be reversed as a group')
    }
    if (existing.some((row) => row.reverses_id === original.id)) {
      throw new Error('Transaction has already been reversed')
    }

    return buildReversalRow(original, new Date().toISOString())
  })
}

export async function reverseTransactionGroup(
  t: Transaction,
): Promise<Transaction[]> {
  if (t.reverses_id !== null) {
    throw new Error('Cannot reverse a reversal transaction')
  }

  return runManyWithOutbox('transactions', (existing) => {
    const original = existing.find((row) => row.id === t.id)
    if (!original || original.deleted) {
      throw new Error('Original transaction not found')
    }
    if (original.reverses_id !== null) {
      throw new Error('Cannot reverse a reversal transaction')
    }

    const groupId = original.group_id ?? null
    const targets = groupId
      ? existing.filter(
          (row) =>
            !row.deleted &&
            row.reverses_id === null &&
            (row.group_id ?? null) === groupId,
        )
      : [original]

    const targetIds = new Set(targets.map((row) => row.id))
    if (
      existing.some(
        (row) => row.reverses_id !== null && targetIds.has(row.reverses_id),
      )
    ) {
      throw new Error(
        groupId
          ? 'Split group has already been reversed'
          : 'Transaction has already been reversed',
      )
    }

    const updatedAt = new Date().toISOString()
    return targets.map((row) => buildReversalRow(row, updatedAt))
  })
}
