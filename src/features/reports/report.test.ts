import { expect, test } from 'vitest'
import type { Transaction } from '../../types.ts'
import { filterTx, sums, withoutReversed } from './report.ts'

const tx = (id: string, over: Partial<Transaction> = {}): Transaction => ({
  id, farm_id: 'f', date: '2026-12-01', description: 'Feed bag', type: 'expense', amount: 0.1,
  is_asset: false, batch_id: null, reverses_id: null, group_id: null, updated_at: '', deleted: false, ...over,
})

test('filters, sums in poisha and hides reversed pairs', () => {
  const rows = [tx('a'), tx('b', { amount: 0.2, batch_id: 'x' }), tx('c', { type: 'income', amount: 1 })]
  expect(sums(rows)).toMatchObject({ in: 1, out: 0.3, profit: 0.7 })
  expect(filterTx(rows, { batch: 'x' })).toHaveLength(1)
  expect(filterTx(rows, { batch: 'none', flow: 'out', query: 'feed' })).toHaveLength(1)
  expect(withoutReversed([...rows, tx('d', { reverses_id: 'a' })]).map((t) => t.id)).toEqual(['b', 'c'])
})
