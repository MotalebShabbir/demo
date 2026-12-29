const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const numberFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
})

const fixed2Formatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function fmtNumber(value: number | string): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? numberFormatter.format(value) : '0'
  }
  const trimmed = value.trim()
  if (trimmed === '') return value
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? numberFormatter.format(parsed) : value
}

export function fmtNumber2(value: number): string {
  if (!Number.isFinite(value)) return '0.00'
  const rounded = Math.round(value * 100) / 100
  return fixed2Formatter.format(rounded === 0 ? 0 : rounded)
}

export function fmtMoney(amount: number): string {
  if (!Number.isFinite(amount)) return '৳0'
  const sign = amount < 0 ? '−' : ''
  const formatted = numberFormatter.format(Math.abs(amount))
  return `${sign}৳${formatted}`
}

export function fmtMoney2(amount: number): string {
  if (!Number.isFinite(amount)) return '৳0.00'
  const rounded = Math.round(amount * 100) / 100
  if (rounded === 0) return '৳0.00'
  const sign = rounded < 0 ? '−' : ''
  return `${sign}৳${fixed2Formatter.format(Math.abs(rounded))}`
}

export function fmtDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim())
  if (!match) return dateStr

  const [, year, monthStr, dayStr] = match
  const monthIndex = Number(monthStr) - 1
  if (monthIndex < 0 || monthIndex > 11) return dateStr

  return `${Number(dayStr)} ${MONTHS_EN[monthIndex]} ${year}`
}
