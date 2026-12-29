import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Brooder, BrooderSnap, MeterReading } from '../../types.ts'
import { BatchCostView } from './BatchCostView.tsx'
import { ReportView } from './ReportView.tsx'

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
  batch_name: 'Finished Chicks',
  watts: 100,
  hours: 12,
  chicks: 30,
}

const SNAP_ZERO: BrooderSnap = {
  id: 'br-z',
  name: 'Brooder Z',
  batch_id: null,
  batch_name: 'Zero Chicks',
  watts: 100,
  hours: 12,
  chicks: 0,
}

const ACTIVE_BROODERS: Brooder[] = [
  {
    ...SNAP_A,
    farm_id: 'f-1',
    updated_at: '2026-12-03T08:00:00.000Z',
    deleted: false,
  },
  {
    ...SNAP_ZERO,
    farm_id: 'f-1',
    updated_at: '2026-12-03T08:00:00.000Z',
    deleted: false,
  },
  {
    ...SNAP_B,
    farm_id: 'f-1',
    updated_at: '2026-12-03T08:00:00.000Z',
    deleted: true,
  },
]

const READINGS: MeterReading[] = [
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

describe('BatchCostView', () => {
  it('renders empty state and finish note when there are no active readings', () => {
    const html = renderToStaticMarkup(
      <BatchCostView
        brooders={ACTIVE_BROODERS}
        readings={[{ ...READINGS[0], deleted: true }]}
      />,
    )
    expect(html).toContain(
      'No readings yet. Add meter readings in Daily to see batch electricity costs.',
    )
    expect(html).toContain(
      'To finish a batch, save a meter reading, then remove its brooder in Settings.',
    )
  })

  it('splits Running and Finished batches with date range, chicks, kWh, cost, and cost per chick', () => {
    const html = renderToStaticMarkup(
      <BatchCostView brooders={ACTIVE_BROODERS} readings={READINGS} />,
    )
    const runningIdx = html.indexOf('Running')
    const finishedIdx = html.indexOf('Finished')
    const alphaIdx = html.indexOf('Batch Alpha')
    const doneIdx = html.indexOf('Finished Chicks')

    expect(runningIdx).toBeGreaterThan(-1)
    expect(finishedIdx).toBeGreaterThan(runningIdx)
    expect(alphaIdx).toBeGreaterThan(runningIdx)
    expect(alphaIdx).toBeLessThan(finishedIdx)
    expect(doneIdx).toBeGreaterThan(finishedIdx)

    expect(html).toContain('1 December 2026 – 3 December 2026')
    expect(html).toContain('9.60')
    expect(html).toContain('৳85.73')
    expect(html).toContain('৳1.71')
    expect(html).toContain('2.40')
    expect(html).toContain('৳21.43')
    expect(html).toContain('৳0.71')
    // Zero Chicks has no readings yet so shows dash for ৳ per chick
    expect(html).toContain('Zero Chicks')
    expect(html).toContain('No readings yet')
    expect(html).toContain('>-</span>')
    expect(html).toContain(
      'To finish a batch, save a meter reading, then remove its brooder in Settings.',
    )
  })

  it('updates rendered output when new synced readings arrive', () => {
    const extraReadings: MeterReading[] = [
      ...READINGS,
      {
        id: 'r-3',
        farm_id: 'f-1',
        at: '2026-12-03T20:00',
        kwh: 120,
        rate: 8.93,
        rate_mode: 'fixed',
        mode: 'farm',
        snapshot: [SNAP_ZERO],
        updated_at: '2026-12-03T20:00:00.000Z',
        deleted: false,
      },
    ]
    const html = renderToStaticMarkup(
      <BatchCostView brooders={ACTIVE_BROODERS} readings={extraReadings} />,
    )
    expect(html).toContain('5.00')
    expect(html).toContain('৳44.65')
    expect(html).toContain('>-</span>')
  })
})

describe('ReportView', () => {
  it('renders empty state when no readings or only one reading exist', () => {
    const noReadings = renderToStaticMarkup(<ReportView readings={[]} />)
    expect(noReadings).toContain('Week')
    expect(noReadings).toContain('Month')
    expect(noReadings).toContain('All time')
    expect(noReadings).toContain(
      'No readings yet. Add meter readings in Daily to see electricity reports.',
    )

    const oneReading = renderToStaticMarkup(
      <ReportView readings={[READINGS[0]]} />,
    )
    expect(oneReading).toContain(
      'No reading periods yet. Save another meter reading in Daily to see reports.',
    )
  })

  it('renders responsive table columns and "-" for zero chicks across week, month, and all time', () => {
    const reportReadings: MeterReading[] = [
      {
        id: 'r-1',
        farm_id: 'f-1',
        at: '2026-12-24T08:00',
        kwh: 100,
        rate: 10,
        rate_mode: 'fixed',
        mode: 'farm',
        snapshot: [SNAP_A],
        updated_at: '2026-12-24T08:00:00.000Z',
        deleted: false,
      },
      {
        id: 'r-2',
        farm_id: 'f-1',
        at: '2026-12-25T08:00',
        kwh: 105,
        rate: 10,
        rate_mode: 'fixed',
        mode: 'farm',
        snapshot: [SNAP_A],
        updated_at: '2026-12-25T08:00:00.000Z',
        deleted: false,
      },
      {
        id: 'r-3',
        farm_id: 'f-1',
        at: '2026-12-27T08:00',
        kwh: 115,
        rate: 10,
        rate_mode: 'fixed',
        mode: 'farm',
        snapshot: [SNAP_ZERO],
        updated_at: '2026-12-27T08:00:00.000Z',
        deleted: false,
      },
      {
        id: 'r-invalid',
        farm_id: 'f-1',
        at: '2026-12-28T08:00',
        kwh: 110,
        rate: 10,
        rate_mode: 'fixed',
        mode: 'farm',
        snapshot: [SNAP_A],
        updated_at: '2026-12-28T08:00:00.000Z',
        deleted: false,
      },
    ]

    const weekHtml = renderToStaticMarkup(
      <ReportView readings={reportReadings} defaultRange="week" />,
    )
    expect(weekHtml).toContain('data-table-wrap')
    expect(weekHtml).toContain('<th>Batch</th>')
    expect(weekHtml).toContain('<th class="num">kWh</th>')
    expect(weekHtml).toContain('<th class="num">Cost</th>')
    expect(weekHtml).toContain('<th class="num">Chicks</th>')
    expect(weekHtml).toContain('<th class="num">৳ per chick</th>')
    // Saturday week start: Dec 27 -> Dec 26..Jan 1, Dec 25 -> Dec 19..Dec 25
    expect(weekHtml).toContain('26 December 2026 – 1 January 2027')
    expect(weekHtml).toContain('19 December 2026 – 25 December 2026')
    expect(weekHtml.indexOf('26 December 2026')).toBeLessThan(
      weekHtml.indexOf('19 December 2026'),
    )
    expect(weekHtml).toContain('10.00')
    expect(weekHtml).toContain('৳100.00')
    expect(weekHtml).toContain('>-</td>')
    expect(weekHtml).toContain('5.00')
    expect(weekHtml).toContain('৳50.00')
    expect(weekHtml).toContain('৳1.00')

    const monthHtml = renderToStaticMarkup(
      <ReportView readings={reportReadings} defaultRange="month" />,
    )
    expect(monthHtml).toContain('December 2026')
    expect(monthHtml).toContain('Batch Alpha')
    expect(monthHtml).toContain('Zero Chicks')

    const allHtml = renderToStaticMarkup(
      <ReportView readings={reportReadings} defaultRange="all" />,
    )
    expect(allHtml).toContain('<h3 class="card-title">All time</h3>')
    expect(allHtml).toContain('৳100.00')
    expect(allHtml).toContain('৳50.00')
  })
})
