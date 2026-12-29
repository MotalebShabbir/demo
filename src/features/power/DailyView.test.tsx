import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { nowLocal } from '../../lib/dates.ts'
import { periods } from '../../logic/power.ts'
import type { Brooder, BrooderSnap, MeterReading } from '../../types.ts'
import {
  computeDailySummary,
  formatMonthLabel,
  formatReadingAt,
  validateReadingInput,
} from './dailyHelpers.ts'
import { DailyView } from './DailyView.tsx'
import { ReadingForm } from './ReadingForm.tsx'
import { ReadingHistory } from './ReadingHistory.tsx'

vi.mock('../../auth/AuthProvider.tsx', () => ({
  useAuth: () => ({
    user: { id: 'u-1', email: 'farmer@example.com' },
    farm: { id: 'f-1', owner_id: 'u-1', name: 'My Farm' },
    loading: false,
  }),
}))

const SNAP_A: BrooderSnap = {
  id: 'br-a',
  name: 'Brooder A',
  batch_id: 'b-1',
  batch_name: 'Batch Alpha',
  watts: 200,
  hours: 24,
  chicks: 50,
}

const SNAP_B: BrooderSnap = {
  id: 'br-b',
  name: 'Brooder B',
  batch_id: null,
  batch_name: 'Bought Chicks',
  watts: 100,
  hours: 12,
  chicks: 30,
}

const BROODERS: Brooder[] = [
  {
    ...SNAP_A,
    farm_id: 'f-1',
    updated_at: '2026-12-01T08:00:00.000Z',
    deleted: false,
  },
  {
    ...SNAP_B,
    farm_id: 'f-1',
    updated_at: '2026-12-01T08:00:00.000Z',
    deleted: false,
  },
  {
    id: 'br-c',
    farm_id: 'f-1',
    name: 'Brooder C',
    batch_id: 'b-1',
    batch_name: 'Batch Alpha',
    watts: 100,
    hours: 12,
    chicks: 20,
    updated_at: '2026-12-01T08:00:00.000Z',
    deleted: false,
  },
  {
    id: 'br-del',
    farm_id: 'f-1',
    name: 'Old Brooder',
    batch_id: null,
    batch_name: 'Old Batch',
    watts: 100,
    hours: 12,
    chicks: 10,
    updated_at: '2026-12-01T08:00:00.000Z',
    deleted: true,
  },
]

const READINGS: MeterReading[] = [
  {
    id: 'r-0',
    farm_id: 'f-1',
    at: '2026-11-28T08:00',
    kwh: 90,
    rate: 8.93,
    rate_mode: 'fixed',
    mode: 'shared',
    snapshot: [SNAP_A, SNAP_B],
    updated_at: '2026-11-28T08:00:00.000Z',
    deleted: false,
  },
  {
    id: 'r-1',
    farm_id: 'f-1',
    at: '2026-12-01T08:00',
    kwh: 100,
    rate: 8.93,
    rate_mode: 'fixed',
    mode: 'shared',
    snapshot: [SNAP_A, SNAP_B],
    updated_at: '2026-12-01T08:00:00.000Z',
    deleted: false,
  },
  {
    id: 'r-2',
    farm_id: 'f-1',
    at: '2026-12-03T08:00',
    kwh: 115,
    rate: 8.93,
    rate_mode: 'fixed',
    mode: 'shared',
    snapshot: [SNAP_A, SNAP_B],
    updated_at: '2026-12-03T08:00:00.000Z',
    deleted: false,
  },
]

describe('dailyHelpers', () => {
  it('formats nowLocal using local calendar and clock values', () => {
    const d = new Date(2026, 11, 28, 9, 5, 42)
    expect(nowLocal(d)).toBe('2026-12-28T09:05')
  })

  it('formats reading timestamp and month labels in English', () => {
    expect(formatReadingAt('2026-12-03T08:00')).toBe('3 December 2026, 08:00')
    expect(formatMonthLabel('2026-12')).toBe('December 2026')
    expect(formatMonthLabel('')).toBe('')
  })

  it('validates reading inputs for add and edit modes', () => {
    expect(validateReadingInput('2026-12-03T08:00', '0', false)).toEqual({
      data: { at: '2026-12-03T08:00', kwh: 0 },
    })
    expect(validateReadingInput('', '10', false)).toEqual({
      error: 'Date and time is required.',
    })
    expect(validateReadingInput('', '120', true)).toEqual({
      data: { at: '', kwh: 120 },
    })
    expect(validateReadingInput('2026-12-03T08:00', '', false)).toEqual({
      error: 'Meter reading is required.',
    })
    expect(validateReadingInput('2026-12-03T08:00', '-1', false)).toEqual({
      error: 'Meter reading must be 0 or greater.',
    })
  })

  it('computes summary for last reading month and excludes invalid periods', () => {
    const readingsWithInvalid: MeterReading[] = [
      ...READINGS,
      {
        id: 'r-3',
        farm_id: 'f-1',
        at: '2026-12-04T08:00',
        kwh: 110,
        rate: 8.93,
        rate_mode: 'fixed',
        mode: 'shared',
        snapshot: [SNAP_A, SNAP_B],
        updated_at: '2026-12-04T08:00:00.000Z',
        deleted: false,
      },
    ]
    const ps = periods(readingsWithInvalid)
    const summary = computeDailySummary(ps, readingsWithInvalid, BROODERS)

    // r-0 -> r-1 ends in 2026-12 (10 kWh shared, est = 18 kWh -> clamped to 10)
    // r-1 -> r-2 ends in 2026-12 (15 kWh shared, est = 12 kWh -> brooders = 12, other = 3)
    // r-2 -> r-3 is invalid (units = -5) and excluded
    expect(summary.month).toBe('2026-12')
    expect(summary.farmKwh).toBeCloseTo(22, 6)
    expect(summary.farmCost).toBeCloseTo(22 * 8.93, 6)
    // br-a and br-c share batch_id 'b-1'; br-b is 'Bought Chicks'; br-del is deleted
    expect(summary.runningBatches).toBe(2)
    expect(summary.firstReading?.id).toBe('r-0')
    expect(summary.lastReading?.id).toBe('r-3')
  })

  it('handles empty readings', () => {
    const summary = computeDailySummary([], [], BROODERS)
    expect(summary).toEqual({
      month: '',
      farmKwh: 0,
      farmCost: 0,
      runningBatches: 2,
      firstReading: null,
      lastReading: null,
    })
  })
})

describe('DailyView, ReadingForm, ReadingHistory', () => {
  it('renders ReadingForm for new reading with datetime-local default and last reading hint', () => {
    const emptyHtml = renderToStaticMarkup(
      <ReadingForm lastReading={null} onSaved={() => {}} />,
    )
    expect(emptyHtml).toContain('Date and time')
    expect(emptyHtml).toContain('type="datetime-local"')
    expect(emptyHtml).toMatch(/value="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}"/)
    expect(emptyHtml).toContain('Total meter reading (kWh)')
    expect(emptyHtml).toContain('Save reading')
    expect(emptyHtml).toContain('Your first reading is the starting point.')

    const html = renderToStaticMarkup(
      <ReadingForm lastReading={READINGS[2]} onSaved={() => {}} />,
    )
    expect(html).toContain('Last reading: 115.00 kWh')
    expect(html).toContain('3 December 2026, 08:00')
  })

  it('renders ReadingForm in edit mode with disabled date/time', () => {
    const html = renderToStaticMarkup(
      <ReadingForm initial={READINGS[1]} onSaved={() => {}} onCancel={() => {}} />,
    )
    expect(html).toContain('disabled=""')
    expect(html).toContain('value="2026-12-01T08:00"')
    expect(html).toContain('value="100"')
    expect(html).toContain('Save change')
    expect(html).toContain('Cancel')
  })

  it('renders ReadingHistory newest first with details, starting reading, and single delete button', () => {
    const ps = periods(READINGS)
    const html = renderToStaticMarkup(
      <ReadingHistory
        readings={READINGS}
        periodList={ps}
        onEdit={() => {}}
        onDeleteLast={async () => {}}
      />,
    )
    expect(html.indexOf('3 December 2026')).toBeLessThan(
      html.indexOf('1 December 2026'),
    )
    expect(html).toContain('home / other 3.00 kWh')
    expect(html).toContain('Brooder A')
    expect(html).toContain('Batch Alpha')
    expect(html).toContain('9.60')
    expect(html).toContain('৳85.73')
    expect(html).toContain('2.40')
    expect(html).toContain('৳21.43')
    expect(html).toContain('Starting reading: 90.00 kWh')
    expect(html.match(/Delete last reading/g)).toHaveLength(1)
  })

  it('allows seeing and editing the very first reading alone', () => {
    const single = [READINGS[0]]
    const html = renderToStaticMarkup(
      <ReadingHistory
        readings={single}
        periodList={[]}
        onEdit={() => {}}
        onDeleteLast={async () => {}}
      />,
    )
    expect(html).toContain('Starting reading: 90.00 kWh')
    expect(html).toContain('Edit reading')
    expect(html).toContain('Delete last reading')
  })

  it('flags negative units with Check reading and excludes them from DailyView totals', () => {
    const readingsWithNeg: MeterReading[] = [
      READINGS[1],
      READINGS[2],
      {
        id: 'r-neg',
        farm_id: 'f-1',
        at: '2026-12-04T08:00',
        kwh: 110,
        rate: 8.93,
        rate_mode: 'fixed',
        mode: 'shared',
        snapshot: [SNAP_A, SNAP_B],
        updated_at: '2026-12-04T08:00:00.000Z',
        deleted: false,
      },
    ]
    const html = renderToStaticMarkup(
      <DailyView
        brooders={BROODERS}
        readings={readingsWithNeg}
        onChanged={() => {}}
      />,
    )
    expect(html).toContain('Farm kWh (December 2026)')
    expect(html).toContain('12.00')
    expect(html).toContain('৳107.16')
    expect(html).toContain('Running batches')
    expect(html).toContain('Check reading')
    expect(html).toContain('Excluded from totals.')
  })

  it('renders empty state in ReadingHistory when no readings exist', () => {
    const html = renderToStaticMarkup(
      <ReadingHistory
        readings={[]}
        periodList={[]}
        onEdit={() => {}}
        onDeleteLast={async () => {}}
      />,
    )
    expect(html).toContain('No readings yet. Add your first meter reading above.')
  })

  it('shows estimated indicator for current-month auto readings', () => {
    const autoReadings: MeterReading[] = [
      { ...READINGS[1], rate_mode: 'auto' },
      { ...READINGS[2], rate_mode: 'auto' },
    ]
    const ps = periods(autoReadings, '2026-12')
    const histHtml = renderToStaticMarkup(
      <ReadingHistory
        readings={autoReadings}
        periodList={ps}
        onEdit={() => {}}
        onDeleteLast={async () => {}}
      />,
    )
    expect(histHtml).toContain('(estimated)')
    expect(histHtml).toContain('(Auto, estimated)')
  })
})
