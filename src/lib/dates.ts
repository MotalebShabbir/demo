const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatLocalDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  return `${year}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function today(): string {
  return formatLocalDate(new Date())
}

export function nowLocal(date: Date = new Date()): string {
  return `${formatLocalDate(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function addDays(dateStr: string, days: number): string {
  const match = ISO_DATE_RE.exec(dateStr.trim())
  if (!match) {
    throw new RangeError(`Invalid date format (expected YYYY-MM-DD): ${dateStr}`)
  }
  if (!Number.isInteger(days)) {
    throw new RangeError(`Invalid day offset (expected integer): ${days}`)
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(0, 0, 0, 0)

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new RangeError(`Invalid calendar date: ${dateStr}`)
  }

  date.setDate(date.getDate() + days)
  return formatLocalDate(date)
}
