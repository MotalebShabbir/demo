import { describe, expect, it } from 'vitest'
import type { Batch } from '../../types.ts'
import { filterBatches } from './filterBatches.ts'

const batches = ['Deshi May', 'Sonali June'].map((name) => ({ name }) as Batch)

describe('filterBatches', () => {
  it('matches part of the name, ignoring case and spaces', () => {
    expect(filterBatches(batches, '  sona ').map((b) => b.name)).toEqual([
      'Sonali June',
    ])
    expect(filterBatches(batches, '')).toHaveLength(2)
    expect(filterBatches(batches, 'xyz')).toHaveLength(0)
  })
})
