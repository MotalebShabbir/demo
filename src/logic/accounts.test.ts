import { expect, test } from 'vitest'
import type { Transaction } from '../types.ts'
import { balances, feeFor } from './accounts.ts'
import { totals } from './cash.ts'

const tx = (over: Partial<Transaction>): Transaction => ({
  id: 'a', farm_id: 'f', date: '2026-12-01', description: 'x', type: 'income', amount: 2000,
  is_asset: false, batch_id: null, reverses_id: null, group_id: null, updated_at: '', deleted: false, ...over,
})

test('transfer with fee moves money and only the fee leaves', () => {
  const rows = [
    tx({ account: 'bkash' }),
    tx({ type: 'transfer', amount: 1000, account: 'bkash', to_account: 'cash' }),
    tx({ type: 'expense', amount: 20, account: 'bkash' }),
  ]
  expect(balances(rows)).toEqual({ cash: 1000, bank: 0, bkash: 980, nagad: 0 })
  expect(totals(rows).cash).toBe(1980)
  expect(feeFor(1000, 18.5)).toBe(18.5)
})
