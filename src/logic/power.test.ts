import { describe, expect, it } from 'vitest'
import type { Brooder, BrooderSnap, MeterMode, MeterReading } from '../types.ts'
import { batchCosts, batchKey, periods, report, weekStart } from './power.ts'
import { averageRate } from './tariff.ts'

function snap(overrides: Partial<BrooderSnap> = {}): BrooderSnap {
  return {
    id: overrides.id ?? 'br-a',
    name: overrides.name ?? 'Brooder A',
    batch_id: overrides.batch_id === undefined ? null : overrides.batch_id,
    batch_name: overrides.batch_name ?? 'Batch A',
    watts: overrides.watts ?? 200,
    hours: overrides.hours ?? 24,
    chicks: overrides.chicks ?? 50,
  }
}

function brooder(overrides: Partial<Brooder> = {}): Brooder {
  return {
    ...snap(overrides),
    farm_id: overrides.farm_id ?? 'f-1',
    updated_at: overrides.updated_at ?? '2026-12-01T00:00:00Z',
    deleted: overrides.deleted ?? false,
  }
}

function reading(overrides: Partial<MeterReading> & Pick<MeterReading, 'id' | 'at' | 'kwh'>): MeterReading {
  return {
    id: overrides.id,
    farm_id: overrides.farm_id ?? 'f-1',
    at: overrides.at,
    kwh: overrides.kwh,
    rate: overrides.rate ?? 8.93,
    rate_mode: overrides.rate_mode ?? 'fixed',
    mode: overrides.mode ?? 'shared',
    snapshot: overrides.snapshot ?? [
      snap({ id: 'br-a', name: 'A', batch_name: 'A', watts: 200, hours: 24, chicks: 50 }),
      snap({ id: 'br-b', name: 'B', batch_name: 'B', watts: 100, hours: 12, chicks: 30 }),
    ],
    updated_at: overrides.updated_at ?? '2026-12-01T00:00:00Z',
    deleted: overrides.deleted ?? false,
  }
}

describe('power periods — section 12.8 examples', () => {
  const cases: Array<{
    label: string
    units: number
    mode: MeterMode
    aKwh: string
    aCost: string
    bKwh: string
    bCost: string
    other: string
  }> = [
    { label: '15 kWh shared', units: 15, mode: 'shared', aKwh: '9.60', aCost: '85.73', bKwh: '2.40', bCost: '21.43', other: '3.00' },
    { label: '15 kWh farm', units: 15, mode: 'farm', aKwh: '12.00', aCost: '107.16', bKwh: '3.00', bCost: '26.79', other: '0.00' },
    { label: '9 kWh shared', units: 9, mode: 'shared', aKwh: '7.20', aCost: '64.30', bKwh: '1.80', bCost: '16.07', other: '0.00' },
    { label: '9 kWh farm', units: 9, mode: 'farm', aKwh: '7.20', aCost: '64.30', bKwh: '1.80', bCost: '16.07', other: '0.00' },
  ]

  for (const c of cases) {
    it(`matches ${c.label}`, () => {
      const rs = [
        reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
        reading({ id: 'r2', at: '2026-12-03T08:00', kwh: 100 + c.units, mode: c.mode, rate: 8.93 }),
      ]
      const [p] = periods(rs)
      expect(p.invalid).toBe(false)
      expect(p.days).toBe(2)
      expect(p.units).toBe(c.units)
      expect(p.parts[0].units.toFixed(2)).toBe(c.aKwh)
      expect(p.parts[0].cost.toFixed(2)).toBe(c.aCost)
      expect(p.parts[1].units.toFixed(2)).toBe(c.bKwh)
      expect(p.parts[1].cost.toFixed(2)).toBe(c.bCost)
      expect(p.other.toFixed(2)).toBe(c.other)
    })
  }

  it('keeps unrounded intermediate values', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
      reading({ id: 'r2', at: '2026-12-03T08:00', kwh: 115, mode: 'shared', rate: 8.93 }),
    ]
    const [p] = periods(rs)
    expect(p.parts[0].cost).toBeCloseTo(9.6 * 8.93, 10)
    expect(p.parts[1].cost).toBeCloseTo(2.4 * 8.93, 10)
  })
})

describe('power edge cases', () => {
  it('uses snapshot, rate, and mode from the ending reading', () => {
    const prevSnap = [snap({ id: 'old', batch_name: 'Old Batch', watts: 500, hours: 24, chicks: 10 })]
    const endSnap = [snap({ id: 'new', batch_name: 'New Batch', watts: 100, hours: 24, chicks: 40 })]
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 50, rate: 5.0, mode: 'shared', snapshot: prevSnap }),
      reading({ id: 'r2', at: '2026-12-02T08:00', kwh: 60, rate: 10.0, mode: 'farm', snapshot: endSnap }),
    ]
    const [p] = periods(rs)
    expect(p.rate).toBe(10.0)
    expect(p.mode).toBe('farm')
    expect(p.parts).toHaveLength(1)
    expect(p.parts[0].batch_name).toBe('New Batch')
    expect(p.parts[0].units).toBeCloseTo(10, 10)
    expect(p.parts[0].cost).toBeCloseTo(100, 10)
    expect(p.other).toBe(0)
  })

  it('sorts out-of-order readings, skips deleted ones, and parses timestamps with seconds', () => {
    const rs = [
      reading({ id: 'r2', at: '2026-12-03T08:00:00', kwh: 115 }),
      reading({ id: 'del', at: '2026-12-02T08:00', kwh: 110, deleted: true }),
      reading({ id: 'r1', at: '2026-12-01T08:00:00', kwh: 100 }),
    ]
    const ps = periods(rs)
    expect(ps).toHaveLength(1)
    expect(ps[0].days).toBe(2)
    expect(ps[0].units).toBe(15)
  })

  it('marks units < 0 as invalid and excludes them from batchCosts and report', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
      reading({ id: 'r2', at: '2026-12-02T08:00', kwh: 110, mode: 'farm', snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 20 })] }),
      reading({ id: 'r3', at: '2026-12-03T08:00', kwh: 105, mode: 'farm', snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 99 })] }),
    ]
    const ps = periods(rs)
    expect(ps).toHaveLength(2)
    expect(ps[0].invalid).toBe(false)
    expect(ps[1].invalid).toBe(true)
    expect(ps[1].units).toBe(-5)
    expect(ps[1].parts[0].units).toBe(0)
    expect(ps[1].parts[0].cost).toBe(0)
    expect(ps[1].other).toBe(0)

    const costs = batchCosts(ps, rs, [])
    expect(costs).toHaveLength(1)
    expect(costs[0].units).toBeCloseTo(10, 10)
    expect(costs[0].chicks).toBe(20)
    expect(costs[0].to).toBe('2026-12-02T08:00')

    const rep = report(ps, 'all')
    expect(rep).toHaveLength(1)
    expect(rep[0].rows[0].units).toBeCloseTo(10, 10)
    expect(rep[0].rows[0].chicks).toBe(20)
  })

  it('handles sum = 0 without NaN or Infinity', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
      reading({
        id: 'r2', at: '2026-12-02T08:00', kwh: 112, mode: 'farm',
        snapshot: [snap({ id: 'z', batch_name: 'Zero', watts: 0, hours: 24, chicks: 10 })],
      }),
    ]
    const [p] = periods(rs)
    expect(p.invalid).toBe(false)
    expect(p.parts[0].units).toBe(0)
    expect(p.parts[0].cost).toBe(0)
    expect(p.other).toBe(12)
  })

  it('clamps floating-point residue with Math.abs(other) < 1e-9 to exact 0', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
      reading({
        id: 'r2', at: '2026-12-02T08:00', kwh: 111, mode: 'farm',
        snapshot: [
          snap({ id: 'b1', batch_name: 'A', watts: 100, hours: 1, chicks: 10 }),
          snap({ id: 'b2', batch_name: 'A', watts: 100, hours: 1, chicks: 10 }),
          snap({ id: 'b3', batch_name: 'A', watts: 100, hours: 1, chicks: 10 }),
        ],
      }),
    ]
    const [p] = periods(rs)
    expect(Object.is(p.other, 0)).toBe(true)
  })

  it('returns null costPerChick when chicks is 0 in batchCosts and report', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
      reading({
        id: 'r2', at: '2026-12-02T08:00', kwh: 110, mode: 'farm', rate: 8.93,
        snapshot: [snap({ batch_name: 'Empty', watts: 200, hours: 24, chicks: 0 })],
      }),
    ]
    const ps = periods(rs)
    const costs = batchCosts(ps, rs, [])
    expect(costs[0].chicks).toBe(0)
    expect(costs[0].costPerChick).toBeNull()

    const rep = report(ps, 'month')
    expect(rep[0].rows[0].chicks).toBe(0)
    expect(rep[0].rows[0].costPerChick).toBeNull()
  })

  it('uses batch_id when present, otherwise trimmed batch_name', () => {
    expect(batchKey({ batch_id: 'uuid-1', batch_name: 'Batch A' })).toBe('uuid-1')
    expect(batchKey({ batch_id: null, batch_name: '  Bought Chicks  ' })).toBe('Bought Chicks')
  })

  it('distinguishes running vs finished chick counts in batchCosts', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 0 }),
      reading({
        id: 'r2', at: '2026-12-03T08:00', kwh: 12, mode: 'shared', rate: 10,
        snapshot: [
          snap({ id: 'br-1', batch_id: 'b-run', batch_name: 'Run', watts: 200, hours: 24, chicks: 50 }),
          snap({ id: 'br-2', batch_id: null, batch_name: 'Done', watts: 100, hours: 12, chicks: 30 }),
        ],
      }),
    ]
    const active = [
      brooder({ id: 'br-1', batch_id: 'b-run', batch_name: 'Run', watts: 200, hours: 24, chicks: 48 }),
      brooder({ id: 'br-3', batch_id: 'b-run', batch_name: 'Run', watts: 100, hours: 12, chicks: 12 }),
      brooder({ id: 'br-del', batch_id: null, batch_name: 'Done', deleted: true, chicks: 99 }),
    ]
    const costs = batchCosts(periods(rs), rs, active)
    const run = costs.find((c) => c.key === 'b-run')!
    const done = costs.find((c) => c.key === 'Done')!
    expect(run.running).toBe(true)
    expect(run.chicks).toBe(60)
    expect(run.costPerChick).toBeCloseTo(96 / 60, 10)
    expect(done.running).toBe(false)
    expect(done.chicks).toBe(30)
    expect(done.costPerChick).toBeCloseTo(24 / 30, 10)
  })
})

describe('power reports and Saturday week start', () => {
  it('matches section 12.8 week start examples', () => {
    expect(weekStart('2026-12-27')).toBe('2026-12-26')
    expect(weekStart('2026-12-25')).toBe('2026-12-19')
    expect(weekStart('2026-12-26')).toBe('2026-12-26')
    expect(weekStart('2027-01-01')).toBe('2026-12-26')
  })

  it('groups reports by week, month, and all time (newest first, last period chicks)', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-24T08:00', kwh: 100 }),
      reading({
        id: 'r2', at: '2026-12-25T08:00', kwh: 105, mode: 'farm', rate: 10,
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 50 })],
      }),
      reading({
        id: 'r3', at: '2026-12-27T08:00', kwh: 115, mode: 'farm', rate: 10,
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 45 })],
      }),
    ]
    const ps = periods(rs)
    const weekly = report(ps, 'week')
    expect(weekly.map((g) => g.key)).toEqual(['2026-12-26', '2026-12-19'])
    expect(weekly[0].rows[0].units).toBeCloseTo(10, 10)
    expect(weekly[0].rows[0].chicks).toBe(45)
    expect(weekly[1].rows[0].units).toBeCloseTo(5, 10)
    expect(weekly[1].rows[0].chicks).toBe(50)

    const monthly = report(ps, 'month')
    expect(monthly.map((g) => g.key)).toEqual(['2026-12'])
    expect(monthly[0].rows[0].units).toBeCloseTo(15, 10)
    expect(monthly[0].rows[0].chicks).toBe(45)

    const all = report(ps, 'all')
    expect(all.map((g) => g.key)).toEqual(['all'])
    expect(all[0].rows[0].cost).toBeCloseTo(150, 10)
  })
})

describe('R1 auto rate mode', () => {
  it('uses calendar month total meter units with averageRate and flags current month as estimated', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-11-30T08:00', kwh: 100 }),
      reading({
        id: 'r2', at: '2026-12-10T08:00', kwh: 140, rate: 8.93, rate_mode: 'auto', mode: 'farm',
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 50 })],
      }),
      reading({
        id: 'r3', at: '2026-12-20T08:00', kwh: 200, rate: 8.93, rate_mode: 'auto', mode: 'farm',
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 50 })],
      }),
      // Invalid reading must NOT inflate monthly total units
      reading({
        id: 'r4', at: '2026-12-21T08:00', kwh: 190, rate: 8.93, rate_mode: 'auto', mode: 'farm',
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 50 })],
      }),
    ]
    const expectedRate = averageRate(100) // 40 + 60 valid units in December
    const ps = periods(rs, '2026-12')
    expect(ps[0].rate_mode).toBe('auto')
    expect(ps[0].rate).toBeCloseTo(expectedRate, 10)
    expect(ps[0].rate_estimated).toBe(true)
    expect(ps[0].parts[0].cost).toBeCloseTo(40 * expectedRate, 10)

    expect(ps[1].rate_mode).toBe('auto')
    expect(ps[1].rate).toBeCloseTo(expectedRate, 10)
    expect(ps[1].rate_estimated).toBe(true)
    expect(ps[1].parts[0].cost).toBeCloseTo(60 * expectedRate, 10)

    expect(ps[2].invalid).toBe(true)
    expect(ps[2].rate_estimated).toBe(false)

    // Past month is NOT marked as estimated
    const pastPs = periods(rs, '2027-01')
    expect(pastPs[0].rate).toBeCloseTo(expectedRate, 10)
    expect(pastPs[0].rate_estimated).toBe(false)
  })

  it('keeps fixed and auto readings separate and defaults missing rate_mode to fixed', () => {
    const legacy = {
      ...reading({
        id: 'r2', at: '2026-12-05T08:00', kwh: 150, rate: 9.0, mode: 'farm',
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 50 })],
      }),
    } as Record<string, unknown>
    delete legacy.rate_mode

    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
      legacy as unknown as MeterReading,
      reading({
        id: 'r3', at: '2026-12-10T08:00', kwh: 200, rate: 9.0, rate_mode: 'auto', mode: 'farm',
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 50 })],
      }),
    ]
    const ps = periods(rs, '2026-12')
    expect(ps[0].rate_mode).toBe('fixed')
    expect(ps[0].rate).toBe(9.0)
    expect(ps[0].rate_estimated).toBe(false)
    expect(ps[0].parts[0].cost).toBeCloseTo(50 * 9.0, 10)

    expect(ps[1].rate_mode).toBe('auto')
    expect(ps[1].rate).toBeCloseTo(averageRate(100), 10)
    expect(ps[1].rate_estimated).toBe(true)
  })

  it('falls back to saved fixed rate when monthly auto units are 0', () => {
    const rs = [
      reading({ id: 'r1', at: '2026-12-01T08:00', kwh: 100 }),
      reading({
        id: 'r2', at: '2026-12-02T08:00', kwh: 100, rate: 8.93, rate_mode: 'auto', mode: 'farm',
        snapshot: [snap({ batch_name: 'A', watts: 200, hours: 24, chicks: 50 })],
      }),
    ]
    const [p] = periods(rs, '2026-12')
    expect(p.rate_mode).toBe('auto')
    expect(p.rate).toBe(8.93)
    expect(p.rate_estimated).toBe(false)
  })
})
