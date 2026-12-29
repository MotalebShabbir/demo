import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TxType } from '../../types.ts'

vi.mock('../../auth/AuthProvider.tsx', () => ({
  useAuth: () => ({
    user: { id: 'u-1' },
    farm: { id: 'f-1', owner_id: 'u-1', name: 'My Farm' },
    loading: false,
  }),
}))

import { DateFilter } from './DateFilter.tsx'
import { EntryForm } from './EntryForm.tsx'
import { TX_TYPE_LABELS } from './txLabels.ts'
import {
  lastDayOfMonth,
  monthRange,
  validateCustomRange,
  yearRange,
} from './dateRange.ts'

const ALL_TX_TYPES: TxType[] = [
  'opening',
  'income',
  'loan_in',
  'deposit',
  'saving_out',
  'expense',
  'saving',
  'insurance',
  'installment',
  'withdraw',
]

describe('dateRange', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('computes full February ranges for non-leap, leap, and century years', () => {
    expect(lastDayOfMonth(2026, 2)).toBe(28)
    expect(lastDayOfMonth(2024, 2)).toBe(29)
    expect(lastDayOfMonth(2100, 2)).toBe(28)
    expect(lastDayOfMonth(2000, 2)).toBe(29)

    expect(monthRange('2026-02-15')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    })
    expect(monthRange('2024-02-10')).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    })
    expect(monthRange('2100-02-01')).toEqual({
      from: '2100-02-01',
      to: '2100-02-28',
    })
    expect(monthRange('2000-02-29')).toEqual({
      from: '2000-02-01',
      to: '2000-02-29',
    })
  })

  it('computes full December and 30-day month ranges', () => {
    expect(lastDayOfMonth(2026, 12)).toBe(31)
    expect(monthRange('2026-12-01')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    })
    expect(monthRange('2026-12-27')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    })
    expect(monthRange('2026-12-31')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    })
    expect(monthRange('2026-04-15')).toEqual({
      from: '2026-04-01',
      to: '2026-04-30',
    })
  })

  it('computes full year ranges for February and December dates', () => {
    expect(yearRange('2026-02-28')).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    })
    expect(yearRange('2026-12-31')).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    })
    expect(yearRange('2024-02-29')).toEqual({
      from: '2024-01-01',
      to: '2024-12-31',
    })
  })

  it('uses local time (not UTC) when defaulting to today', () => {
    vi.useFakeTimers()
    // Local 00:05 on Feb 1 (in UTC+6 this is still Jan 31 in UTC)
    vi.setSystemTime(new Date(2026, 1, 1, 0, 5, 0))
    expect(monthRange()).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(yearRange()).toEqual({ from: '2026-01-01', to: '2026-12-31' })

    // Local 23:55 on Dec 31
    vi.setSystemTime(new Date(2026, 11, 31, 23, 55, 0))
    expect(monthRange()).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(yearRange()).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })

  it('validates custom ranges and rejects from > to or invalid dates', () => {
    expect(validateCustomRange('2026-02-01', '2026-02-28')).toEqual({
      range: { from: '2026-02-01', to: '2026-02-28' },
    })
    expect(validateCustomRange('2026-12-15', '2026-12-15')).toEqual({
      range: { from: '2026-12-15', to: '2026-12-15' },
    })
    expect(validateCustomRange('2026-12-20', '2026-12-10')).toEqual({
      error: 'Start date cannot be after end date.',
    })
    expect(validateCustomRange('', '2026-12-10')).toEqual({
      error: 'Both start and end dates are required.',
    })
    expect(validateCustomRange('2026-02-30', '2026-03-01')).toEqual({
      error: 'Please enter valid dates.',
    })
  })
})

describe('DateFilter and EntryForm', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders DateFilter buttons with This month active by default', () => {
    const html = renderToStaticMarkup(<DateFilter onChange={() => {}} />)

    expect(html).toContain('This month')
    expect(html).toContain('This year')
    expect(html).toContain('Custom')
    expect(html).not.toContain('name="from"')
  })

  it('renders EntryForm with local today default, all TxTypes, asset checkbox on expense, and optional batch', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 1, 1, 0, 5, 0))

    const html = renderToStaticMarkup(<EntryForm onSaved={() => {}} />)

    expect(html).toContain('value="2026-02-01"')
    for (const type of ALL_TX_TYPES) {
      expect(html).toContain(`value="${type}"`)
      expect(html).toContain(TX_TYPE_LABELS[type])
    }
    expect(html).toContain('Description')
    expect(html).toContain('Amount')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('Batch (optional')
    expect(html).toContain('select 2+ to split')
    expect(html).toContain('Save Entry')
  })
})
