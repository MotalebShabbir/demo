import type { BatchStatus, MeterMode, RateMode, Species, TxType } from '../types.ts'

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const AT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/

export const SPECIES_SET = new Set<Species>(['chicken', 'quail', 'duck'])
export const BATCH_STATUS_SET = new Set<BatchStatus>(['active', 'closed'])
export const METER_MODE_SET = new Set<MeterMode>(['shared', 'farm'])
export const RATE_MODE_SET = new Set<RateMode>(['fixed', 'auto'])
export const TX_TYPE_SET = new Set<TxType>([
  'opening',
  'income',
  'loan_in',
  'loan_open',
  'deposit',
  'saving_out',
  'transfer',
  'expense',
  'saving',
  'insurance',
  'installment',
  'withdraw',
])

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const m = DATE_RE.exec(value)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const d = new Date(0)
  d.setFullYear(year, month - 1, day)
  d.setHours(0, 0, 0, 0)
  return (
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  )
}

export function isValidLocalDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const m = AT_RE.exec(value)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = m[6] ? Number(m[6]) : 0
  const d = new Date(0)
  d.setFullYear(year, month - 1, day)
  d.setHours(hour, minute, second, 0)
  return (
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day &&
    d.getHours() === hour &&
    d.getMinutes() === minute &&
    d.getSeconds() === second
  )
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isValidAmount(value: unknown): value is number {
  return (
    isFiniteNumber(value) &&
    value > 0 &&
    value < 1e12 &&
    Number(value.toFixed(2)) === value
  )
}
