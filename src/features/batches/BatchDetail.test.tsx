import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Batch } from '../../types.ts'
import { buildHatchUpdate, hatchRatePercent, validateHatchedCount } from './batchHatch.ts'
import { BatchPage } from './BatchPage.tsx'

const SAMPLE_BATCH: Batch = {
  id: 'batch-123',
  farm_id: 'farm-1',
  name: 'Batch Beta',
  species: 'chicken',
  egg_count: 100,
  set_date: '2026-12-08',
  hatched_count: null,
  status: 'active',
  updated_at: '2026-12-08T00:00:00.000Z',
  deleted: false,
}

describe('batchHatch', () => {
  it('validates hatched count bounds and whole numbers', () => {
    expect(validateHatchedCount('', 100)).toEqual({ error: 'Hatched count is required.' })
    expect(validateHatchedCount('   ', 100)).toEqual({ error: 'Hatched count is required.' })
    expect(validateHatchedCount('-1', 100)).toEqual({
      error: 'Hatched count must be a whole number (0 or more).',
    })
    expect(validateHatchedCount('12.5', 100)).toEqual({
      error: 'Hatched count must be a whole number (0 or more).',
    })
    expect(validateHatchedCount('101', 100)).toEqual({
      error: 'Hatched count cannot exceed egg count (100).',
    })
    expect(validateHatchedCount('0', 100)).toEqual({ value: 0 })
    expect(validateHatchedCount('85', 100)).toEqual({ value: 85 })
    expect(validateHatchedCount('100', 100)).toEqual({ value: 100 })
  })

  it('computes hatch rate percentage rounded to at most 1 decimal place', () => {
    expect(hatchRatePercent(null, 100)).toBeNull()
    expect(hatchRatePercent(10, 0)).toBeNull()
    expect(hatchRatePercent(0, 100)).toBe(0)
    expect(hatchRatePercent(85, 100)).toBe(85)
    expect(hatchRatePercent(6, 9)).toBe(66.7)
    expect(hatchRatePercent(2, 3)).toBe(66.7)
    expect(hatchRatePercent(1, 3)).toBe(33.3)
    expect(hatchRatePercent(1, 8)).toBe(12.5)
    expect(hatchRatePercent(7, 100)).toBe(7)
  })

  it('preserves batch id and fields including closed status when building hatch update', () => {
    const update = buildHatchUpdate({ ...SAMPLE_BATCH, status: 'closed' }, 82)
    expect(update).toEqual({
      id: 'batch-123',
      farm_id: 'farm-1',
      name: 'Batch Beta',
      species: 'chicken',
      egg_count: 100,
      set_date: '2026-12-08',
      hatched_count: 82,
      status: 'closed',
      deleted: false,
    })
    expect(update.updated_at).toBeUndefined()
  })
})

describe('BatchPage', () => {
  it('renders New Batch button, Active/Closed tabs, and initial loading state', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <BatchPage />
      </MemoryRouter>,
    )
    expect(html).toContain('+ New Batch')
    expect(html).toContain('Active')
    expect(html).toContain('Closed')
    expect(html).toContain('aria-selected="true"')
    expect(html).toContain('Loading batches...')
  })
})
