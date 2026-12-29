import { fmtDate } from '../../lib/format.ts'
import { batchKey } from '../../logic/power.ts'
import type { Brooder, MeterReading, PowerPeriod } from '../../types.ts'

export interface DailySummary {
  month: string
  farmKwh: number
  farmCost: number
  runningBatches: number
  firstReading: MeterReading | null
  lastReading: MeterReading | null
}

export function sortActiveReadings(readings: readonly MeterReading[]): MeterReading[] {
  return readings
    .filter((r) => !r.deleted)
    .sort(
      (a, b) =>
        a.at.slice(0, 16).localeCompare(b.at.slice(0, 16)) ||
        a.updated_at.localeCompare(b.updated_at) ||
        a.id.localeCompare(b.id),
    )
}

export function computeDailySummary(
  periodList: readonly PowerPeriod[],
  readings: readonly MeterReading[],
  brooders: readonly Brooder[],
): DailySummary {
  const sorted = sortActiveReadings(readings)
  const firstReading = sorted.length > 0 ? sorted[0] : null
  const lastReading = sorted.length > 0 ? sorted[sorted.length - 1] : null
  const month = lastReading ? lastReading.at.slice(0, 7) : ''

  let farmKwh = 0
  let farmCost = 0
  if (month) {
    for (const period of periodList) {
      if (period.invalid || !period.at.startsWith(month)) continue
      for (const part of period.parts) {
        farmKwh += part.units
        farmCost += part.cost
      }
    }
  }

  const runningBatches = new Set(
    brooders.filter((b) => !b.deleted).map(batchKey),
  ).size

  return { month, farmKwh, farmCost, runningBatches, firstReading, lastReading }
}

export function formatReadingAt(at: string): string {
  const datePart = fmtDate(at)
  const timePart = at.trim().slice(11, 16)
  return /^\d{2}:\d{2}$/.test(timePart) ? `${datePart}, ${timePart}` : datePart
}

export function formatMonthLabel(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return ''
  return fmtDate(`${month}-01`).replace(/^1\s+/, '')
}

export function validateReadingInput(
  at: string,
  kwhText: string,
  isEdit: boolean,
): { data: { at: string; kwh: number } } | { error: string } {
  const trimmedAt = at.trim()
  if (!isEdit && !trimmedAt) {
    return { error: 'Date and time is required.' }
  }
  if (!kwhText.trim()) {
    return { error: 'Meter reading is required.' }
  }
  const kwh = Number(kwhText)
  if (!Number.isFinite(kwh) || kwh < 0) {
    return { error: 'Meter reading must be 0 or greater.' }
  }
  return { data: { at: trimmedAt.slice(0, 16), kwh } }
}
