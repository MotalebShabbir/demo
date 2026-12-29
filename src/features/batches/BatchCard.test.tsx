import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Batch } from '../../types.ts'
import { BatchCard } from './BatchCard.tsx'

const BASE_BATCH: Batch = {
  id: 'b-1',
  farm_id: 'f-1',
  name: 'Batch Alpha',
  species: 'chicken',
  egg_count: 100,
  set_date: '2026-12-08',
  hatched_count: null,
  status: 'active',
  updated_at: '2026-12-08T00:00:00Z',
  deleted: false,
}

describe('BatchCard', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows species, egg count, and next upcoming milestone date', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 10, 12, 0, 0))

    const html = renderToStaticMarkup(
      <BatchCard batch={BASE_BATCH} onClick={() => {}} />,
    )

    expect(html).toContain('Batch Alpha')
    expect(html).toContain('Chicken')
    expect(html).toContain('100 eggs')
    expect(html).toContain('Next: Candling (Day 7)')
    expect(html).toContain('15 December 2026')
  })

  it('shows a non-empty fallback when nextStep is null and hatch count is missing', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 0, 10, 12, 0, 0))

    const html = renderToStaticMarkup(
      <BatchCard batch={BASE_BATCH} onClick={() => {}} />,
    )

    expect(html).toContain('All milestones completed')
    expect(html).toContain('record hatch count')
  })

  it('shows hatch count summary when nextStep is null and hatch count is recorded', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 0, 10, 12, 0, 0))

    const html = renderToStaticMarkup(
      <BatchCard batch={{ ...BASE_BATCH, hatched_count: 85 }} onClick={() => {}} />,
    )

    expect(html).toContain('Hatched: 85 / 100')
  })

  it('shows Closed state without next milestone for closed batches', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 10, 12, 0, 0))

    const closedHtml = renderToStaticMarkup(
      <BatchCard batch={{ ...BASE_BATCH, status: 'closed' }} onClick={() => {}} />,
    )
    expect(closedHtml).toContain('Closed')
    expect(closedHtml).not.toContain('Next:')

    const closedHatchedHtml = renderToStaticMarkup(
      <BatchCard
        batch={{ ...BASE_BATCH, status: 'closed', hatched_count: 82 }}
        onClick={() => {}}
      />,
    )
    expect(closedHatchedHtml).toContain('Closed · Hatched: 82 / 100')
  })
})
