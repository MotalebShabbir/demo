import { describe, expect, it } from 'vitest'
import type { Transaction } from '../types.ts'
import { totals } from './cash.ts'
import { dueDate, loanStates } from './loans.ts'

const terms = { total: 1100, count: 3, every: 'month' as const, first: '2027-01-31', paid: 1 }
const loan = { id: 'L', type: 'loan_open', amount: 1000, loan: terms, reverses_id: null, deleted: false } as Transaction
const pay = (id: string, type: string, amount: number) =>
  ({ id, type, amount, loan_id: 'L', reverses_id: null, deleted: false }) as Transaction

describe('loans', () => {
  it('clamps month ends', () => {
    expect([0, 1, 2].map((i) => dueDate(terms, i))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31'])
  })
  it('tracks payments and remainder', () => {
    const [a] = loanStates([loan])
    expect([a.nextPrincipal, a.nextCharge, a.left]).toEqual([333.33, 33.33, 733.34])
    const [b] = loanStates([loan, pay('1', 'installment', 333.33), pay('2', 'expense', 33.33)])
    expect([b.nextPrincipal, b.nextCharge, b.paid]).toEqual([333.34, 33.34, 2])
  })
  it('existing loan does not change cash', () => {
    expect(totals([loan]).cash).toBe(0)
  })
})
