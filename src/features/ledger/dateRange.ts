import { addDays, today } from '../../lib/dates.ts'

export interface DateRange {
  from: string
  to: string
}

function parseYearMonth(dateStr: string): { year: number; month: number } {
  const normalized = addDays(dateStr, 0)
  const [yearStr, monthStr] = normalized.split('-')
  return { year: Number(yearStr), month: Number(monthStr) }
}

export function lastDayOfMonth(year: number, month: number): number {
  const date = new Date(0)
  date.setFullYear(year, month, 0)
  date.setHours(0, 0, 0, 0)
  return date.getDate()
}

export function monthRange(dateStr: string = today()): DateRange {
  const { year, month } = parseYearMonth(dateStr)
  const y = String(year).padStart(4, '0')
  const m = String(month).padStart(2, '0')
  const last = String(lastDayOfMonth(year, month)).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${last}` }
}

export function yearRange(dateStr: string = today()): DateRange {
  const { year } = parseYearMonth(dateStr)
  const y = String(year).padStart(4, '0')
  return { from: `${y}-01-01`, to: `${y}-12-31` }
}

export function validateCustomRange(
  from: string,
  to: string,
): { range: DateRange } | { error: string } {
  const trimmedFrom = from.trim()
  const trimmedTo = to.trim()
  if (!trimmedFrom || !trimmedTo) {
    return { error: 'Both start and end dates are required.' }
  }

  let validFrom: string
  let validTo: string
  try {
    validFrom = addDays(trimmedFrom, 0)
    validTo = addDays(trimmedTo, 0)
  } catch {
    return { error: 'Please enter valid dates.' }
  }

  if (validFrom > validTo) {
    return { error: 'Start date cannot be after end date.' }
  }

  return { range: { from: validFrom, to: validTo } }
}
