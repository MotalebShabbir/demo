import { expect, test } from 'vitest'
import type { Batch } from '../types.ts'
import { hatcherWarnings } from './hatcher.ts'

const batch: Batch = { id: 'a', farm_id: 'f', name: 'A', species: 'chicken', egg_count: 80, set_date: '2026-12-01', hatched_count: null, status: 'active', updated_at: '', deleted: false }

test('warns on capacity and different hatch days only when stays overlap', () => {
  expect(hatcherWarnings({ species: 'chicken', set_date: '2026-12-02' }, 50, [batch], 100)).toHaveLength(2)
  expect(hatcherWarnings({ species: 'chicken', set_date: '2027-01-02' }, 50, [batch], 100)).toEqual([])
})
