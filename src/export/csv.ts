export type CsvCell = string | number | boolean | null | undefined

export type CsvRow = Record<string, CsvCell>

const UTF8_BOM = '\uFEFF'
const FORMULA_PREFIX = /^[=+\-@]/
const NEEDS_QUOTING = /[",\r\n]/

function sanitizeCsvText(value: string): string {
  return FORMULA_PREFIX.test(value) ? `'${value}` : value
}

export function escapeCsvField(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return ''
    return Object.is(value, -0) ? '0' : String(value)
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'

  const safe = sanitizeCsvText(value)
  if (NEEDS_QUOTING.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`
  }
  return safe
}

export function toCsv(rows: readonly CsvRow[]): string {
  if (rows.length === 0) return UTF8_BOM

  const headers = Object.keys(rows[0])
  const headerLine = headers.map((h) => escapeCsvField(h)).join(',')
  const dataLines = rows.map((row) =>
    headers.map((h) => escapeCsvField(row[h])).join(','),
  )

  return `${UTF8_BOM}${[headerLine, ...dataLines].join('\r\n')}`
}

export function downloadCsv(name: string, rows: readonly CsvRow[]): void {
  const filename = name.endsWith('.csv') ? name : `${name}.csv`
  const content = toCsv(rows)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)

  URL.revokeObjectURL(url)
}
