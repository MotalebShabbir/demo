import type { Totals, Transaction, TxType } from '../types.ts'

const CASH_IN_TYPES = new Set<TxType>([
  'opening',
  'income',
  'loan_in',
  'deposit',
  'saving_out',
])

function toPoisha(amount: number): number {
  return Math.round(amount * 100)
}

function txDirection(t: Pick<Transaction, 'type' | 'reverses_id'>): 1 | -1 {
  const base: 1 | -1 = CASH_IN_TYPES.has(t.type) ? 1 : -1
  return t.reverses_id ? (-base as 1 | -1) : base
}

function signedPoisha(
  t: Pick<Transaction, 'type' | 'amount' | 'reverses_id'>,
): number {
  // A transfer only moves money between accounts.
  return t.type === 'transfer' || t.type === 'loan_open' ? 0 : txDirection(t) * toPoisha(t.amount)
}

export function signedAmount(
  t: Pick<Transaction, 'type' | 'amount' | 'reverses_id'>,
): number {
  return signedPoisha(t) / 100
}

export function totals(txns: readonly Transaction[]): Totals {
  let cashPoisha = 0
  let incomePoisha = 0
  let expensePoisha = 0
  let assetPoisha = 0

  for (const t of txns) {
    if (t.deleted) continue
    const poisha = toPoisha(t.amount)
    const effect = t.reverses_id ? -1 : 1

    cashPoisha += signedPoisha(t)

    if (t.type === 'income') {
      incomePoisha += effect * poisha
    } else if (t.type === 'expense') {
      if (t.is_asset) {
        assetPoisha += effect * poisha
      } else {
        expensePoisha += effect * poisha
      }
    } else if (t.type === 'insurance') {
      expensePoisha += effect * poisha
    } else if (t.type === 'saving') {
      assetPoisha += effect * poisha
    } else if (t.type === 'saving_out') {
      assetPoisha -= effect * poisha
    }
  }

  return {
    cash: cashPoisha / 100,
    income: incomePoisha / 100,
    expense: expensePoisha / 100,
    asset: assetPoisha / 100,
  }
}
