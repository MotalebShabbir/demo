import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LedgerRow } from '../features/ledger/LedgerRow.tsx'
import type { Transaction, TxType } from '../types.ts'
import { signedAmount, totals } from './cash.ts'

let nextId = 1

function makeTx(
  overrides: Partial<Transaction> & Pick<Transaction, 'type' | 'amount'>,
): Transaction {
  return {
    id: overrides.id ?? `tx-${nextId++}`,
    farm_id: overrides.farm_id ?? 'f-1',
    date: overrides.date ?? '2026-12-27',
    description: overrides.description ?? overrides.type,
    type: overrides.type,
    amount: overrides.amount,
    is_asset: overrides.is_asset ?? false,
    batch_id: overrides.batch_id ?? null,
    reverses_id: overrides.reverses_id ?? null,
    group_id: null,
    updated_at: overrides.updated_at ?? '2026-12-27T00:00:00Z',
    deleted: overrides.deleted ?? false,
  }
}

describe('cash', () => {
  it('matches the 8,229 example', () => {
    const txns = [
      makeTx({ type: 'opening', amount: 17284 }),
      makeTx({ type: 'income', amount: 805 }),
      makeTx({ type: 'expense', amount: 8360 }),
      makeTx({ type: 'loan_in', amount: 2000 }),
      makeTx({ type: 'installment', amount: 3500 }),
    ]

    expect(totals(txns)).toEqual({
      cash: 8229,
      income: 805,
      expense: 8360,
      asset: 0,
    })
  })

  it('handles every TxType with correct cash, income, expense, and asset rules', () => {
    const cases: Array<{
      type: TxType
      amount: number
      signed: number
      expected: { cash: number; income: number; expense: number; asset: number }
    }> = [
      { type: 'opening', amount: 100, signed: 100, expected: { cash: 100, income: 0, expense: 0, asset: 0 } },
      { type: 'income', amount: 100, signed: 100, expected: { cash: 100, income: 100, expense: 0, asset: 0 } },
      { type: 'loan_in', amount: 100, signed: 100, expected: { cash: 100, income: 0, expense: 0, asset: 0 } },
      { type: 'deposit', amount: 100, signed: 100, expected: { cash: 100, income: 0, expense: 0, asset: 0 } },
      { type: 'saving_out', amount: 100, signed: 100, expected: { cash: 100, income: 0, expense: 0, asset: -100 } },
      { type: 'expense', amount: 100, signed: -100, expected: { cash: -100, income: 0, expense: 100, asset: 0 } },
      { type: 'saving', amount: 100, signed: -100, expected: { cash: -100, income: 0, expense: 0, asset: 100 } },
      { type: 'insurance', amount: 100, signed: -100, expected: { cash: -100, income: 0, expense: 100, asset: 0 } },
      { type: 'installment', amount: 100, signed: -100, expected: { cash: -100, income: 0, expense: 0, asset: 0 } },
      { type: 'withdraw', amount: 100, signed: -100, expected: { cash: -100, income: 0, expense: 0, asset: 0 } },
    ]

    for (const c of cases) {
      const tx = makeTx({ type: c.type, amount: c.amount })
      expect(signedAmount(tx)).toBe(c.signed)
      expect(totals([tx])).toEqual(c.expected)
    }
  })

  it('counts is_asset expense as asset instead of expense', () => {
    const assetExpense = makeTx({ type: 'expense', amount: 5000, is_asset: true })

    expect(signedAmount(assetExpense)).toBe(-5000)
    expect(totals([assetExpense])).toEqual({
      cash: -5000,
      income: 0,
      expense: 0,
      asset: 5000,
    })
  })

  it('handles saving_out increasing cash and decreasing asset', () => {
    const txns = [
      makeTx({ type: 'opening', amount: 1000 }),
      makeTx({ type: 'saving', amount: 600 }),
      makeTx({ type: 'saving_out', amount: 250 }),
    ]

    expect(totals(txns)).toEqual({
      cash: 650,
      income: 0,
      expense: 0,
      asset: 350,
    })
  })

  it('reverses cash, income, expense, and asset effects on reversal entries', () => {
    const income = makeTx({ id: 'inc-1', type: 'income', amount: 400 })
    const incomeRev = makeTx({ type: 'income', amount: 400, reverses_id: income.id })
    const expense = makeTx({ id: 'exp-1', type: 'expense', amount: 150 })
    const expenseRev = makeTx({ type: 'expense', amount: 150, reverses_id: expense.id })
    const assetExp = makeTx({ id: 'ast-1', type: 'expense', amount: 900, is_asset: true })
    const assetRev = makeTx({ type: 'expense', amount: 900, is_asset: true, reverses_id: assetExp.id })
    const savingOut = makeTx({ id: 'so-1', type: 'saving_out', amount: 200 })
    const savingOutRev = makeTx({ type: 'saving_out', amount: 200, reverses_id: savingOut.id })

    expect(signedAmount(incomeRev)).toBe(-400)
    expect(signedAmount(expenseRev)).toBe(150)
    expect(signedAmount(assetRev)).toBe(900)
    expect(signedAmount(savingOutRev)).toBe(-200)
    expect(totals([income, incomeRev, expense, expenseRev, assetExp, assetRev, savingOut, savingOutRev])).toEqual({
      cash: 0,
      income: 0,
      expense: 0,
      asset: 0,
    })
  })

  it('adds decimals accurately using integer poisha (0.1 + 0.2 = 0.3)', () => {
    const txns = [
      makeTx({ type: 'income', amount: 0.1 }),
      makeTx({ type: 'income', amount: 0.2 }),
    ]

    expect(totals(txns)).toEqual({
      cash: 0.3,
      income: 0.3,
      expense: 0,
      asset: 0,
    })
  })

  it('does not filter by date and ignores deleted rows', () => {
    const txns = [
      makeTx({ type: 'income', amount: 100, date: '2020-01-01' }),
      makeTx({ type: 'expense', amount: 40, date: '2099-12-31' }),
      makeTx({ type: 'income', amount: 999, deleted: true }),
    ]

    expect(totals(txns)).toEqual({
      cash: 60,
      income: 100,
      expense: 40,
      asset: 0,
    })
  })
})

describe('LedgerRow', () => {
  it('shows Reverse button on normal rows with signed formatted money', () => {
    const tx = makeTx({
      type: 'expense',
      description: 'Feed bags',
      amount: 3500,
      date: '2026-12-27',
    })
    const html = renderToStaticMarkup(
      createElement(LedgerRow, { tx, onReverse: () => {} }),
    )

    expect(html).toContain('Feed bags')
    expect(html).toContain('27 December 2026')
    expect(html).toContain('Expense')
    expect(html).toContain('−৳3,500')
    expect(html).toContain('Reverse')
  })

  it('hides Reverse button on reversal rows', () => {
    const tx = makeTx({
      type: 'expense',
      description: 'Reversal: Feed bags',
      amount: 3500,
      date: '2026-12-27',
      reverses_id: 'tx-orig',
      group_id: null,
    })
    const html = renderToStaticMarkup(
      createElement(LedgerRow, { tx, onReverse: () => {} }),
    )

    expect(html).toContain('Reversal: Feed bags')
    expect(html).toContain('+৳3,500')
    expect(html).not.toContain('>Reverse<')
  })
})
