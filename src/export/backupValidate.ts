import type { DataStore } from '../data/db.ts'
import type {
  Batch,
  BatchStatus,
  Brooder,
  BrooderSnap,
  MeterMode,
  MeterReading,
  PowerSettings,
  RateMode,
  Species,
  Transaction,
  TxType,
} from '../types.ts'
import {
  BATCH_STATUS_SET,
  isFiniteNumber,
  isNonEmptyString,
  isRecord,
  isUuid,
  isValidAmount,
  isValidDate,
  isValidLocalDateTime,
  METER_MODE_SET,
  RATE_MODE_SET,
  SPECIES_SET,
  TX_TYPE_SET,
} from './backupChecks.ts'

export const BACKUP_VERSION = 1

export interface BackupData {
  batches: Batch[]
  transactions: Transaction[]
  brooders: Brooder[]
  meter_readings: MeterReading[]
  power_settings: PowerSettings[]
}

export interface BackupFile {
  version: typeof BACKUP_VERSION
  exported_at: string
  data: BackupData
}

export type BackupValidationResult =
  | {
      ok: true
      backup: BackupFile
      counts: Record<DataStore, number>
      deletedCounts: Record<DataStore, number>
    }
  | { ok: false; error: string }

function validateBaseRow(
  row: unknown,
  label: string,
  seenIds: Set<string>,
): Record<string, unknown> | string {
  if (!isRecord(row)) return `${label} must be an object.`
  if (!isUuid(row.id)) return `${label} has an invalid id.`
  if (seenIds.has(row.id)) return `${label} has duplicate id "${row.id}".`
  if (!isUuid(row.farm_id)) return `${label} has an invalid farm_id.`
  if (typeof row.deleted !== 'boolean') return `${label} has an invalid deleted flag.`
  if (!isNonEmptyString(row.updated_at)) return `${label} has an invalid updated_at.`
  seenIds.add(row.id)
  return row
}

function validateBatches(raw: unknown): Batch[] | string {
  if (!Array.isArray(raw)) return 'Backup "data.batches" must be an array.'
  const seen = new Set<string>()
  const out: Batch[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const label = `Batch #${i + 1}`
    const r = validateBaseRow(raw[i], label, seen)
    if (typeof r === 'string') return r
    if (!isNonEmptyString(r.name)) return `${label} is missing a name.`
    if (!SPECIES_SET.has(r.species as Species)) return `${label} has invalid species.`
    if (!Number.isInteger(r.egg_count) || (r.egg_count as number) <= 0) {
      return `${label} egg_count must be an integer greater than 0.`
    }
    if (!isValidDate(r.set_date)) return `${label} has invalid set_date.`
    if (
      r.hatched_count !== null &&
      (!Number.isInteger(r.hatched_count) ||
        (r.hatched_count as number) < 0 ||
        (r.hatched_count as number) > (r.egg_count as number))
    ) {
      return `${label} hatched_count must be between 0 and egg_count.`
    }
    const status = r.status === undefined ? 'active' : r.status
    if (!BATCH_STATUS_SET.has(status as BatchStatus)) {
      return `${label} has invalid status.`
    }
    out.push({
      id: r.id as string,
      farm_id: r.farm_id as string,
      name: (r.name as string).trim(),
      species: r.species as Species,
      egg_count: r.egg_count as number,
      set_date: r.set_date,
      hatched_count: r.hatched_count as number | null,
      infertile_count: Number.isInteger(r.infertile_count) ? (r.infertile_count as number) : null,
      deaths: Array.isArray(r.deaths) ? (r.deaths as { date: string; count: number; reason: string }[]) : [],
      status: status as BatchStatus,
      updated_at: r.updated_at as string,
      deleted: r.deleted as boolean,
    })
  }
  return out
}

function validateTransactions(
  raw: unknown,
  batchIds: Set<string>,
): Transaction[] | string {
  if (!Array.isArray(raw)) return 'Backup "data.transactions" must be an array.'
  const seen = new Set<string>()
  const out: Transaction[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const label = `Transaction #${i + 1}`
    const r = validateBaseRow(raw[i], label, seen)
    if (typeof r === 'string') return r
    if (!isValidDate(r.date)) return `${label} has invalid date.`
    if (!isNonEmptyString(r.description)) return `${label} is missing description.`
    if (!TX_TYPE_SET.has(r.type as TxType)) return `${label} has invalid type.`
    if (!isValidAmount(r.amount)) return `${label} has invalid amount.`
    if (typeof r.is_asset !== 'boolean') return `${label} has invalid is_asset.`
    if (r.is_asset && r.type !== 'expense') {
      return `${label} marks a non-expense transaction as asset.`
    }
    if (r.batch_id !== null && (!isUuid(r.batch_id) || !batchIds.has(r.batch_id))) {
      return `${label} references a missing batch_id.`
    }
    if (r.reverses_id !== null && !isUuid(r.reverses_id)) {
      return `${label} has invalid reverses_id.`
    }
    const groupId = r.group_id === undefined ? null : r.group_id
    if (groupId !== null && !isUuid(groupId)) {
      return `${label} has invalid group_id.`
    }
    out.push({
      id: r.id as string,
      farm_id: r.farm_id as string,
      date: r.date,
      description: (r.description as string).trim(),
      type: r.type as TxType,
      amount: r.amount,
      is_asset: r.is_asset,
      batch_id: r.batch_id as string | null,
      reverses_id: r.reverses_id as string | null,
      group_id: groupId as string | null,
      category: typeof r.category === 'string' ? r.category.slice(0, 40) : null,
      party: typeof r.party === 'string' ? r.party.slice(0, 80) : null,
      account: ['cash', 'bank', 'bkash', 'nagad'].includes(r.account as string) ? (r.account as 'cash') : null,
      to_account: ['cash', 'bank', 'bkash', 'nagad'].includes(r.to_account as string) ? (r.to_account as 'cash') : null,
      loan_id: typeof r.loan_id === 'string' ? r.loan_id : null,
      loan: typeof r.loan === 'object' ? (r.loan as Transaction['loan']) : null,
      updated_at: r.updated_at as string,
      deleted: r.deleted as boolean,
    })
  }
  const byId = new Map(out.map((t) => [t.id, t]))
  const reversed = new Set<string>()
  const groupMeta = new Map<
    string,
    { farm_id: string; date: string; type: TxType; is_asset: boolean }
  >()
  const groupBatchKeys = new Set<string>()
  for (const tx of out) {
    if (tx.group_id !== null) {
      const existingGroup = groupMeta.get(tx.group_id)
      if (!existingGroup) {
        groupMeta.set(tx.group_id, {
          farm_id: tx.farm_id,
          date: tx.date,
          type: tx.type,
          is_asset: tx.is_asset,
        })
      } else if (
        existingGroup.farm_id !== tx.farm_id ||
        existingGroup.date !== tx.date ||
        existingGroup.type !== tx.type ||
        existingGroup.is_asset !== tx.is_asset
      ) {
        return `Split group "${tx.group_id}" has inconsistent farm_id, date, type, or is_asset.`
      }
      if (tx.reverses_id === null && tx.batch_id !== null) {
        const key = `${tx.group_id}:${tx.batch_id}`
        if (groupBatchKeys.has(key)) {
          return `Split group "${tx.group_id}" contains duplicate batch "${tx.batch_id}".`
        }
        groupBatchKeys.add(key)
      }
    }
    if (tx.reverses_id === null) continue
    if (tx.reverses_id === tx.id) return `Transaction "${tx.id}" cannot reverse itself.`
    const orig = byId.get(tx.reverses_id)
    if (!orig) return `Transaction "${tx.id}" reverses a missing transaction.`
    if (orig.reverses_id !== null) {
      return `Transaction "${tx.id}" cannot reverse a reversal transaction.`
    }
    if (reversed.has(orig.id)) {
      return `Transaction "${orig.id}" is reversed more than once.`
    }
    if (
      orig.type !== tx.type ||
      orig.amount !== tx.amount ||
      orig.date !== tx.date ||
      orig.is_asset !== tx.is_asset ||
      orig.batch_id !== tx.batch_id ||
      orig.group_id !== tx.group_id
    ) {
      return `Reversal "${tx.id}" does not match its original transaction.`
    }
    reversed.add(orig.id)
  }
  return out
}

function validateBrooders(raw: unknown, batchIds: Set<string>): Brooder[] | string {
  if (!Array.isArray(raw)) return 'Backup "data.brooders" must be an array.'
  const seen = new Set<string>()
  const out: Brooder[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const label = `Brooder #${i + 1}`
    const r = validateBaseRow(raw[i], label, seen)
    if (typeof r === 'string') return r
    if (!isNonEmptyString(r.name)) return `${label} is missing a name.`
    if (r.batch_id !== null && (!isUuid(r.batch_id) || !batchIds.has(r.batch_id))) {
      return `${label} references a missing batch_id.`
    }
    if (!isNonEmptyString(r.batch_name)) return `${label} is missing batch_name.`
    if (!isFiniteNumber(r.watts) || r.watts < 0) return `${label} has invalid watts.`
    if (!isFiniteNumber(r.hours) || r.hours < 0 || r.hours > 24) {
      return `${label} hours must be between 0 and 24.`
    }
    if (!Number.isInteger(r.chicks) || (r.chicks as number) < 0) {
      return `${label} chicks must be a non-negative integer.`
    }
    out.push({
      id: r.id as string,
      farm_id: r.farm_id as string,
      name: (r.name as string).trim(),
      batch_id: r.batch_id as string | null,
      batch_name: (r.batch_name as string).trim(),
      watts: r.watts,
      hours: r.hours,
      chicks: r.chicks as number,
      updated_at: r.updated_at as string,
      deleted: r.deleted as boolean,
    })
  }
  return out
}

function validateSnap(raw: unknown, label: string): BrooderSnap | string {
  if (!isRecord(raw)) return `${label} snapshot entry must be an object.`
  if (!isNonEmptyString(raw.id)) return `${label} snapshot entry is missing id.`
  if (!isNonEmptyString(raw.name)) return `${label} snapshot entry is missing name.`
  if (raw.batch_id !== null && !isUuid(raw.batch_id)) {
    return `${label} snapshot entry has invalid batch_id.`
  }
  if (!isNonEmptyString(raw.batch_name)) {
    return `${label} snapshot entry is missing batch_name.`
  }
  if (!isFiniteNumber(raw.watts) || raw.watts < 0) {
    return `${label} snapshot entry has invalid watts.`
  }
  if (!isFiniteNumber(raw.hours) || raw.hours < 0 || raw.hours > 24) {
    return `${label} snapshot entry has invalid hours.`
  }
  if (!Number.isInteger(raw.chicks) || (raw.chicks as number) < 0) {
    return `${label} snapshot entry has invalid chicks.`
  }
  return {
    id: raw.id,
    name: raw.name,
    batch_id: raw.batch_id as string | null,
    batch_name: raw.batch_name,
    watts: raw.watts,
    hours: raw.hours,
    chicks: raw.chicks as number,
  }
}

function validateMeterReadings(raw: unknown): MeterReading[] | string {
  if (!Array.isArray(raw)) return 'Backup "data.meter_readings" must be an array.'
  const seen = new Set<string>()
  const out: MeterReading[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const label = `Meter reading #${i + 1}`
    const r = validateBaseRow(raw[i], label, seen)
    if (typeof r === 'string') return r
    if (!isValidLocalDateTime(r.at)) return `${label} has invalid timestamp.`
    if (!isFiniteNumber(r.kwh) || r.kwh < 0) return `${label} has invalid kwh.`
    if (!isFiniteNumber(r.rate) || r.rate <= 0) return `${label} has invalid rate.`
    const rateMode = r.rate_mode === undefined ? 'fixed' : r.rate_mode
    if (!RATE_MODE_SET.has(rateMode as RateMode)) {
      return `${label} has invalid rate_mode.`
    }
    if (!METER_MODE_SET.has(r.mode as MeterMode)) return `${label} has invalid mode.`
    if (!Array.isArray(r.snapshot)) return `${label} snapshot must be an array.`
    const snapshot: BrooderSnap[] = []
    for (const s of r.snapshot) {
      const checked = validateSnap(s, label)
      if (typeof checked === 'string') return checked
      snapshot.push(checked)
    }
    out.push({
      id: r.id as string,
      farm_id: r.farm_id as string,
      at: r.at.slice(0, 16),
      kwh: r.kwh,
      rate: r.rate,
      rate_mode: rateMode as RateMode,
      mode: r.mode as MeterMode,
      snapshot,
      updated_at: r.updated_at as string,
      deleted: r.deleted as boolean,
    })
  }
  return out
}

function validatePowerSettings(raw: unknown): PowerSettings[] | string {
  if (!Array.isArray(raw)) return 'Backup "data.power_settings" must be an array.'
  if (raw.length > 1) return 'Backup can contain at most one power_settings row.'
  const seen = new Set<string>()
  const out: PowerSettings[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const label = `Power settings #${i + 1}`
    const r = validateBaseRow(raw[i], label, seen)
    if (typeof r === 'string') return r
    if (!isFiniteNumber(r.rate) || r.rate <= 0) return `${label} has invalid rate.`
    if (!METER_MODE_SET.has(r.meter_mode as MeterMode)) {
      return `${label} has invalid meter_mode.`
    }
    const rateMode = r.rate_mode === undefined ? 'fixed' : r.rate_mode
    if (!RATE_MODE_SET.has(rateMode as RateMode)) {
      return `${label} has invalid rate_mode.`
    }
    out.push({
      id: r.id as string,
      farm_id: r.farm_id as string,
      rate: r.rate,
      meter_mode: r.meter_mode as MeterMode,
      rate_mode: rateMode as RateMode,
      updated_at: r.updated_at as string,
      deleted: r.deleted as boolean,
    })
  }
  return out
}

export function validateBackupJson(text: string): BackupValidationResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'Invalid JSON file.' }
  }
  if (!isRecord(parsed)) return { ok: false, error: 'Backup file must be a JSON object.' }
  if (parsed.version !== BACKUP_VERSION) {
    return { ok: false, error: `Unsupported backup version: ${String(parsed.version)}.` }
  }
  if (!isNonEmptyString(parsed.exported_at)) {
    return { ok: false, error: 'Backup file is missing exported_at date.' }
  }
  if (!isRecord(parsed.data)) {
    return { ok: false, error: 'Backup file is missing "data" object.' }
  }

  const batches = validateBatches(parsed.data.batches)
  if (typeof batches === 'string') return { ok: false, error: batches }
  const batchIds = new Set(batches.map((b) => b.id))

  const transactions = validateTransactions(parsed.data.transactions, batchIds)
  if (typeof transactions === 'string') return { ok: false, error: transactions }

  const brooders = validateBrooders(parsed.data.brooders, batchIds)
  if (typeof brooders === 'string') return { ok: false, error: brooders }

  const meter_readings = validateMeterReadings(parsed.data.meter_readings)
  if (typeof meter_readings === 'string') return { ok: false, error: meter_readings }

  const power_settings = validatePowerSettings(parsed.data.power_settings)
  if (typeof power_settings === 'string') return { ok: false, error: power_settings }

  const data: BackupData = {
    batches,
    transactions,
    brooders,
    meter_readings,
    power_settings,
  }
  const counts: Record<DataStore, number> = {
    batches: batches.length,
    transactions: transactions.length,
    brooders: brooders.length,
    meter_readings: meter_readings.length,
    power_settings: power_settings.length,
  }
  const deletedCounts: Record<DataStore, number> = {
    batches: batches.filter((r) => r.deleted).length,
    transactions: transactions.filter((r) => r.deleted).length,
    brooders: brooders.filter((r) => r.deleted).length,
    meter_readings: meter_readings.filter((r) => r.deleted).length,
    power_settings: power_settings.filter((r) => r.deleted).length,
  }
  if (Object.values(counts).every((n) => n === 0)) {
    return { ok: false, error: 'Backup file contains no records.' }
  }

  return {
    ok: true,
    backup: {
      version: BACKUP_VERSION,
      exported_at: parsed.exported_at,
      data,
    },
    counts,
    deletedCounts,
  }
}
