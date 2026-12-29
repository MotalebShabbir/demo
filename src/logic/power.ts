import type {
  Brooder,
  BrooderSnap,
  MeterReading,
  PowerPeriod,
  RateMode,
} from '../types.ts'
import { averageRate } from './tariff.ts'

export type ReportRange = 'week' | 'month' | 'all'

export interface BatchPowerCost {
  key: string
  batch_id: string | null
  batch_name: string
  running: boolean
  from: string | null
  to: string | null
  units: number
  cost: number
  chicks: number
  costPerChick: number | null
}

export interface ReportBatchRow {
  key: string
  batch_id: string | null
  batch_name: string
  units: number
  cost: number
  chicks: number
  costPerChick: number | null
}

export interface ReportGroup {
  key: string
  rows: ReportBatchRow[]
}

const MS_PER_DAY = 86_400_000
const AT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function parseAtMs(at: string): number {
  const m = AT_RE.exec(at.trim())
  if (!m) throw new RangeError(`Invalid reading timestamp: ${at}`)
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], m[6] ? +m[6] : 0)
}

export function weekStart(dateStr: string): string {
  const m = DATE_RE.exec(dateStr.trim().slice(0, 10))
  if (!m) throw new RangeError(`Invalid date format (expected YYYY-MM-DD): ${dateStr}`)
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  // Shift back to Saturday (getUTCDay(): Sat = 6 -> 0, Sun = 0 -> 1, Fri = 5 -> 6).
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7))
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}

export function batchKey(b: Pick<BrooderSnap, 'batch_id' | 'batch_name'>): string {
  return b.batch_id ? b.batch_id : b.batch_name.trim()
}

export function normalizeRateMode(value: unknown): RateMode {
  return value === 'auto' ? 'auto' : 'fixed'
}

function sortedActiveReadings(readings: readonly MeterReading[]): MeterReading[] {
  return readings
    .filter((r) => !r.deleted)
    .sort((a, b) => parseAtMs(a.at) - parseAtMs(b.at))
}

export function periods(
  readings: readonly MeterReading[],
  currentMonth?: string,
): PowerPeriod[] {
  const sorted = sortedActiveReadings(readings)
  const monthlyUnits = new Map<string, number>()

  for (let i = 1; i < sorted.length; i++) {
    const units = sorted[i].kwh - sorted[i - 1].kwh
    if (units < 0) continue
    const month = sorted[i].at.slice(0, 7)
    monthlyUnits.set(month, (monthlyUnits.get(month) ?? 0) + units)
  }

  const out: PowerPeriod[] = []
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const cur = sorted[i]
    const units = cur.kwh - prev.kwh
    const days = (parseAtMs(cur.at) - parseAtMs(prev.at)) / MS_PER_DAY
    const rateMode = normalizeRateMode(cur.rate_mode)
    const month = cur.at.slice(0, 7)
    if (units < 0) {
      const parts = cur.snapshot.map((b) => ({ ...b, units: 0, cost: 0 }))
      out.push({
        reading_id: cur.id, from_at: prev.at, at: cur.at,
        prev_kwh: prev.kwh, kwh: cur.kwh, units, days,
        rate: cur.rate, rate_mode: rateMode, rate_estimated: false,
        mode: cur.mode, parts, other: 0, invalid: true,
      })
      continue
    }
    const monthTotal = monthlyUnits.get(month) ?? 0
    const useAuto = rateMode === 'auto' && monthTotal > 0
    const effectiveRate = useAuto ? averageRate(monthTotal) : cur.rate
    const rateEstimated = useAuto && Boolean(currentMonth && month === currentMonth)

    const est = cur.snapshot.map((b) => (b.watts * b.hours * days) / 1000)
    const sum = est.reduce((acc, v) => acc + v, 0)
    const k = sum === 0 ? 0 : cur.mode === 'farm' ? units / sum : Math.min(1, units / sum)
    const parts = cur.snapshot.map((b, j) => {
      const partUnits = est[j] * k
      return { ...b, units: partUnits, cost: partUnits * effectiveRate }
    })
    const rawOther = units - sum * k
    const other = Math.abs(rawOther) < 1e-9 ? 0 : rawOther
    out.push({
      reading_id: cur.id, from_at: prev.at, at: cur.at,
      prev_kwh: prev.kwh, kwh: cur.kwh, units, days,
      rate: effectiveRate, rate_mode: rateMode, rate_estimated: rateEstimated,
      mode: cur.mode, parts, other, invalid: false,
    })
  }
  return out
}

export function batchCosts(
  periodList: readonly PowerPeriod[],
  readings: readonly MeterReading[],
  brooders: readonly Brooder[],
): BatchPowerCost[] {
  const prevAtById = new Map<string, string>()
  const sortedR = sortedActiveReadings(readings)
  for (let i = 1; i < sortedR.length; i++) prevAtById.set(sortedR[i].id, sortedR[i - 1].at)

  type Acc = { batch_id: string | null; batch_name: string; from: string | null; to: string | null; units: number; cost: number; chicks: number }
  const map = new Map<string, Acc>()
  const ensure = (b: Pick<BrooderSnap, 'batch_id' | 'batch_name'>): Acc => {
    const key = batchKey(b)
    let entry = map.get(key)
    if (!entry) {
      entry = { batch_id: b.batch_id, batch_name: b.batch_name.trim(), from: null, to: null, units: 0, cost: 0, chicks: 0 }
      map.set(key, entry)
    }
    return entry
  }

  const valid = periodList.filter((p) => !p.invalid).sort((a, b) => parseAtMs(a.at) - parseAtMs(b.at))
  for (const p of valid) {
    const fromAt = prevAtById.get(p.reading_id) ?? p.from_at
    const periodChicks = new Map<string, number>()
    for (const part of p.parts) {
      const key = batchKey(part)
      const acc = ensure(part)
      acc.units += part.units
      acc.cost += part.cost
      if (!acc.from) acc.from = fromAt
      acc.to = p.at
      acc.batch_name = part.batch_name.trim()
      periodChicks.set(key, (periodChicks.get(key) ?? 0) + part.chicks)
    }
    for (const [key, count] of periodChicks) map.get(key)!.chicks = count
  }

  const activeChicks = new Map<string, number>()
  for (const b of brooders) {
    if (b.deleted) continue
    const key = batchKey(b)
    const acc = ensure(b)
    acc.batch_name = b.batch_name.trim()
    activeChicks.set(key, (activeChicks.get(key) ?? 0) + b.chicks)
  }

  return Array.from(map.entries()).map(([key, acc]) => {
    const running = activeChicks.has(key)
    const chicks = running ? activeChicks.get(key)! : acc.chicks
    return {
      key, batch_id: acc.batch_id, batch_name: acc.batch_name, running,
      from: acc.from, to: acc.to, units: acc.units, cost: acc.cost,
      chicks, costPerChick: chicks > 0 ? acc.cost / chicks : null,
    }
  })
}

export function report(periodList: readonly PowerPeriod[], range: ReportRange): ReportGroup[] {
  const valid = periodList.filter((p) => !p.invalid).sort((a, b) => parseAtMs(a.at) - parseAtMs(b.at))
  const groups = new Map<string, Map<string, { batch_id: string | null; batch_name: string; units: number; cost: number; chicks: number }>>()

  for (const p of valid) {
    const gKey = range === 'all' ? 'all' : range === 'month' ? p.at.slice(0, 7) : weekStart(p.at.slice(0, 10))
    let g = groups.get(gKey)
    if (!g) {
      g = new Map()
      groups.set(gKey, g)
    }
    const periodChicks = new Map<string, number>()
    for (const part of p.parts) {
      const bKey = batchKey(part)
      let row = g.get(bKey)
      if (!row) {
        row = { batch_id: part.batch_id, batch_name: part.batch_name.trim(), units: 0, cost: 0, chicks: 0 }
        g.set(bKey, row)
      }
      row.units += part.units
      row.cost += part.cost
      row.batch_name = part.batch_name.trim()
      periodChicks.set(bKey, (periodChicks.get(bKey) ?? 0) + part.chicks)
    }
    for (const [bKey, count] of periodChicks) g.get(bKey)!.chicks = count
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, g]) => ({
      key,
      rows: Array.from(g.entries()).map(([bKey, r]) => ({
        key: bKey, batch_id: r.batch_id, batch_name: r.batch_name,
        units: r.units, cost: r.cost, chicks: r.chicks,
        costPerChick: r.chicks > 0 ? r.cost / r.chicks : null,
      })),
    }))
}
