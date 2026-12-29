import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import type { Transaction } from '../../types.ts'
import { batchFinancialItems, batchFinancials } from './batchFinancials.ts'

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: overrides.id ?? 'tx-1',
    farm_id: 'farm-1',
    date: '2026-12-10',
    description: 'Sample entry',
    type: 'income',
    amount: 100,
    is_asset: false,
    batch_id: 'batch-1',
    reverses_id: null,
    group_id: null,
    updated_at: '2026-12-10T00:00:00.000Z',
    deleted: false,
    ...overrides,
  }
}

describe('batchFinancials', () => {
  it('sums income, expense (including insurance), and integer-poisha profit across all dates', () => {
    const txns: Transaction[] = [
      makeTx({ id: 't1', date: '2025-01-05', type: 'income', amount: 100.1 }),
      makeTx({ id: 't2', date: '2026-12-27', type: 'income', amount: 200.2 }),
      makeTx({ id: 't3', date: '2025-06-15', type: 'expense', amount: 50.05 }),
      makeTx({ id: 't4', date: '2026-03-01', type: 'insurance', amount: 50.2 }),
    ]

    expect(batchFinancials(txns, 'batch-1')).toEqual({
      income: 300.3,
      expense: 100.25,
      profit: 200.05,
    })
  })

  it('excludes transactions from other batches, unlinked rows, and deleted rows', () => {
    const txns: Transaction[] = [
      makeTx({ id: 't1', type: 'income', amount: 500, batch_id: 'batch-1' }),
      makeTx({ id: 't2', type: 'expense', amount: 200, batch_id: 'batch-1' }),
      makeTx({ id: 't3', type: 'income', amount: 900, batch_id: 'batch-2' }),
      makeTx({ id: 't4', type: 'expense', amount: 400, batch_id: null }),
      makeTx({ id: 't5', type: 'income', amount: 700, batch_id: 'batch-1', deleted: true }),
    ]

    expect(batchFinancials(txns, 'batch-1')).toEqual({
      income: 500,
      expense: 200,
      profit: 300,
    })
  })

  it('cancels reversed income and expense entries', () => {
    const txns: Transaction[] = [
      makeTx({ id: 'inc-1', type: 'income', amount: 1000 }),
      makeTx({ id: 'inc-1-rev', type: 'income', amount: 1000, reverses_id: 'inc-1' }),
      makeTx({ id: 'inc-2', type: 'income', amount: 450 }),
      makeTx({ id: 'exp-1', type: 'expense', amount: 300 }),
      makeTx({ id: 'exp-1-rev', type: 'expense', amount: 300, reverses_id: 'exp-1' }),
      makeTx({ id: 'exp-2', type: 'expense', amount: 150 }),
    ]

    expect(batchFinancials(txns, 'batch-1')).toEqual({
      income: 450,
      expense: 150,
      profit: 300,
    })
  })

  it('excludes asset expenses and non-income/non-expense types', () => {
    const txns: Transaction[] = [
      makeTx({ id: 't1', type: 'income', amount: 600 }),
      makeTx({ id: 't2', type: 'expense', amount: 250, is_asset: true }),
      makeTx({ id: 't3', type: 'opening', amount: 1000 }),
      makeTx({ id: 't4', type: 'loan_in', amount: 2000 }),
      makeTx({ id: 't5', type: 'deposit', amount: 500 }),
      makeTx({ id: 't6', type: 'saving', amount: 400 }),
      makeTx({ id: 't7', type: 'saving_out', amount: 200 }),
      makeTx({ id: 't8', type: 'installment', amount: 300 }),
      makeTx({ id: 't9', type: 'withdraw', amount: 100 }),
    ]

    expect(batchFinancials(txns, 'batch-1')).toEqual({
      income: 600,
      expense: 0,
      profit: 600,
    })
  })

  it('handles loss accurately and avoids negative zero', () => {
    const loss = batchFinancials(
      [
        makeTx({ id: 't1', type: 'income', amount: 100.1 }),
        makeTx({ id: 't2', type: 'expense', amount: 250.35 }),
      ],
      'batch-1',
    )
    expect(loss).toEqual({
      income: 100.1,
      expense: 250.35,
      profit: -150.25,
    })

    const even = batchFinancials(
      [
        makeTx({ id: 't1', type: 'income', amount: 250.5 }),
        makeTx({ id: 't2', type: 'expense', amount: 250.5 }),
      ],
      'batch-1',
    )
    expect(Object.is(even.profit, 0)).toBe(true)
    expect(batchFinancials([], 'batch-1')).toEqual({ income: 0, expense: 0, profit: 0 })
  })
})

describe('batchFinancialItems', () => {
  it('renders loss in red with a minus sign', () => {
    const items = batchFinancialItems({ income: 1000, expense: 1450.5, profit: -450.5 })
    expect(items).toEqual([
      { label: 'Income', value: '৳1,000', tone: 'income' },
      { label: 'Expense', value: '৳1,450.5', tone: 'expense' },
      { label: 'Profit', value: '−৳450.5', tone: 'expense' },
    ])

    const html = renderToStaticMarkup(<SummaryBox items={items} />)
    expect(html).toContain('Income')
    expect(html).toContain('Expense')
    expect(html).toContain('Profit')
    expect(html).toContain('summary-value tone-expense">−৳450.5</span>')
  })

  it('renders positive profit in green and zero profit without tone', () => {
    expect(batchFinancialItems({ income: 1200, expense: 700, profit: 500 })[2]).toEqual({
      label: 'Profit',
      value: '৳500',
      tone: 'income',
    })
    expect(batchFinancialItems({ income: 0, expense: 0, profit: 0 })[2]).toEqual({
      label: 'Profit',
      value: '৳0',
      tone: undefined,
    })
  })
})
