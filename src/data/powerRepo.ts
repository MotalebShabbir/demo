import type {
  Brooder,
  BrooderSnap,
  MeterMode,
  MeterReading,
  PowerSettings,
  RateMode,
} from '../types.ts'
import {
  abortQuietly,
  getAll,
  getDb,
  notifyOutboxChanged,
  putWithOutbox,
  runWithOutbox,
} from './db.ts'

export const DEFAULT_RATE = 8.93
export const DEFAULT_METER_MODE: MeterMode = 'shared'
export const DEFAULT_RATE_MODE: RateMode = 'fixed'

const VALID_MODES = new Set<MeterMode>(['shared', 'farm'])
const VALID_RATE_MODES = new Set<RateMode>(['fixed', 'auto'])
const AT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/

export type BrooderInput = Omit<
  Brooder,
  'id' | 'batch_id' | 'updated_at' | 'deleted'
> &
  Partial<Pick<Brooder, 'id' | 'batch_id' | 'updated_at' | 'deleted'>>

export type ReadingInput = {
  id?: string
  farm_id: string
  at: string
  kwh: number
}

export type PowerSettingsInput = {
  id?: string
  farm_id: string
  rate: number
  meter_mode: MeterMode
  rate_mode?: RateMode
  updated_at?: string
  deleted?: boolean
}

function normalizeRateMode(value: unknown): RateMode {
  return value === 'auto' ? 'auto' : DEFAULT_RATE_MODE
}

function requireFarmId(raw: string): string {
  const farm_id = raw.trim()
  if (!farm_id) throw new Error('Farm ID is required')
  return farm_id
}

function normalizeAt(raw: string): string {
  const trimmed = raw.trim()
  const m = AT_RE.exec(trimmed)
  if (!m) {
    throw new RangeError(`Invalid reading date and time: ${raw}`)
  }
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = m[6] ? Number(m[6]) : 0
  const d = new Date(0)
  d.setFullYear(year, month - 1, day)
  d.setHours(hour, minute, second, 0)
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute ||
    d.getSeconds() !== second
  ) {
    throw new RangeError(`Invalid reading date and time: ${raw}`)
  }
  return trimmed.slice(0, 16)
}

function compareReadings(a: MeterReading, b: MeterReading): number {
  return (
    a.at.slice(0, 16).localeCompare(b.at.slice(0, 16)) ||
    a.updated_at.localeCompare(b.updated_at) ||
    a.id.localeCompare(b.id)
  )
}

function toSnap(b: Brooder): BrooderSnap {
  return {
    id: b.id,
    name: b.name,
    batch_id: b.batch_id,
    batch_name: b.batch_name,
    watts: b.watts,
    hours: b.hours,
    chicks: b.chicks,
  }
}

function validateBrooder(input: BrooderInput): Brooder {
  const farm_id = requireFarmId(input.farm_id)
  const name = input.name.trim()
  if (!name) throw new Error('Brooder name is required')
  const batch_name = input.batch_name.trim()
  if (!batch_name) throw new Error('Batch name is required')
  if (!Number.isFinite(input.watts) || input.watts < 0) {
    throw new Error('Watts must be 0 or greater')
  }
  if (!Number.isFinite(input.hours) || input.hours < 0 || input.hours > 24) {
    throw new Error('Hours per day must be between 0 and 24')
  }
  if (!Number.isInteger(input.chicks) || input.chicks < 0) {
    throw new Error('Chicks must be a non-negative whole number')
  }

  return {
    id: input.id?.trim() || crypto.randomUUID(),
    farm_id,
    name,
    batch_id: input.batch_id?.trim() || null,
    batch_name,
    watts: input.watts,
    hours: input.hours,
    chicks: input.chicks,
    updated_at: input.updated_at?.trim() || new Date().toISOString(),
    deleted: input.deleted ?? false,
  }
}

function validateSettings(input: PowerSettingsInput): PowerSettings {
  const farm_id = requireFarmId(input.farm_id)
  if (input.id !== undefined && input.id.trim() !== farm_id) {
    throw new Error('Settings ID must match farm ID')
  }
  if (!Number.isFinite(input.rate) || input.rate <= 0) {
    throw new Error('Rate must be greater than 0')
  }
  if (!VALID_MODES.has(input.meter_mode)) {
    throw new Error('Invalid meter mode')
  }
  const rate_mode = input.rate_mode ?? DEFAULT_RATE_MODE
  if (!VALID_RATE_MODES.has(rate_mode)) {
    throw new Error('Invalid rate mode')
  }
  return {
    id: farm_id,
    farm_id,
    rate: input.rate,
    meter_mode: input.meter_mode,
    rate_mode,
    updated_at: input.updated_at?.trim() || new Date().toISOString(),
    deleted: input.deleted ?? false,
  }
}

export async function saveBrooder(input: BrooderInput): Promise<Brooder> {
  const row = validateBrooder(input)
  if (!row.batch_id) return putWithOutbox('brooders', row)

  const db = await getDb()
  const tx = db.transaction(['brooders', 'batches', 'outbox'], 'readwrite')
  try {
    const batch = await tx.objectStore('batches').get(row.batch_id)
    if (batch && batch.farm_id !== row.farm_id) {
      throw new Error('Batch must belong to the same farm')
    }
  } catch (err) {
    abortQuietly(tx)
    throw err
  }
  await Promise.all([
    tx.objectStore('brooders').put(row),
    tx.objectStore('outbox').add({
      table: 'brooders',
      row,
      created_at: Date.now(),
    }),
    tx.done,
  ])
  notifyOutboxChanged()
  return row
}

export async function listBrooders(): Promise<Brooder[]> {
  const rows = await getAll('brooders')
  return rows
    .filter((b) => !b.deleted)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export async function removeBrooder(id: string): Promise<Brooder> {
  return runWithOutbox('brooders', (existing) => {
    const current = existing.find((b) => b.id === id)
    if (!current || current.deleted) throw new Error('Brooder not found')
    return { ...current, deleted: true, updated_at: new Date().toISOString() }
  })
}

export async function getPowerSettings(farmId: string): Promise<PowerSettings> {
  const farm_id = requireFarmId(farmId)
  const rows = await getAll('power_settings')
  const found = rows.find((s) => s.id === farm_id && !s.deleted)
  return found
    ? { ...found, rate_mode: normalizeRateMode(found.rate_mode) }
    : {
        id: farm_id,
        farm_id,
        rate: DEFAULT_RATE,
        meter_mode: DEFAULT_METER_MODE,
        rate_mode: DEFAULT_RATE_MODE,
        updated_at: '',
        deleted: false,
      }
}

export async function savePowerSettings(
  input: PowerSettingsInput,
): Promise<PowerSettings> {
  return putWithOutbox('power_settings', validateSettings(input))
}

export async function saveReading(input: ReadingInput): Promise<MeterReading> {
  const farm_id = requireFarmId(input.farm_id)
  if (!Number.isFinite(input.kwh) || input.kwh < 0) {
    throw new Error('Meter reading must be 0 or greater')
  }
  const id = input.id?.trim() || crypto.randomUUID()

  const db = await getDb()
  const tx = db.transaction(
    ['meter_readings', 'brooders', 'power_settings', 'outbox'],
    'readwrite',
  )
  let row: MeterReading
  try {
    const [allReadings, allBrooders, allSettings] = await Promise.all([
      tx.objectStore('meter_readings').getAll(),
      tx.objectStore('brooders').getAll(),
      tx.objectStore('power_settings').getAll(),
    ])
    const existing = allReadings.find((r) => r.id === id)
    const nowIso = new Date().toISOString()

    if (existing) {
      if (existing.deleted) throw new Error('Reading not found')
      const sorted = allReadings
        .filter((r) => !r.deleted && r.farm_id === existing.farm_id)
        .sort(compareReadings)
      const idx = sorted.findIndex((r) => r.id === existing.id)
      const prev = idx > 0 ? sorted[idx - 1] : null
      const next = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null
      if (prev && input.kwh < prev.kwh) {
        throw new Error('Meter reading cannot be less than the previous reading')
      }
      if (next && input.kwh > next.kwh) {
        throw new Error('Meter reading cannot be greater than the next reading')
      }
      row = {
        ...existing,
        kwh: input.kwh,
        rate_mode: normalizeRateMode(existing.rate_mode),
        updated_at: nowIso,
      }
    } else {
      const at = normalizeAt(input.at)
      const activeBrooders = allBrooders.filter(
        (b) => !b.deleted && b.farm_id === farm_id,
      )
      const sorted = allReadings
        .filter((r) => !r.deleted && r.farm_id === farm_id)
        .sort(compareReadings)
      if (sorted.length === 0 && activeBrooders.length === 0) {
        throw new Error('Add a brooder in Settings first.')
      }
      if (sorted.length > 0) {
        const last = sorted[sorted.length - 1]
        if (at <= last.at.slice(0, 16)) {
          throw new Error('Reading time must be after the last reading')
        }
        if (input.kwh < last.kwh) {
          throw new Error('Meter reading cannot be less than the previous reading')
        }
      }
      const settings = allSettings.find((s) => s.id === farm_id && !s.deleted)
      row = {
        id,
        farm_id,
        at,
        kwh: input.kwh,
        rate: settings ? settings.rate : DEFAULT_RATE,
        rate_mode: settings ? normalizeRateMode(settings.rate_mode) : DEFAULT_RATE_MODE,
        mode: settings ? settings.meter_mode : DEFAULT_METER_MODE,
        snapshot: activeBrooders.map(toSnap),
        updated_at: nowIso,
        deleted: false,
      }
    }
  } catch (err) {
    abortQuietly(tx)
    throw err
  }

  await Promise.all([
    tx.objectStore('meter_readings').put(row),
    tx.objectStore('outbox').add({
      table: 'meter_readings',
      row,
      created_at: Date.now(),
    }),
    tx.done,
  ])
  notifyOutboxChanged()
  return row
}

export async function listReadings(): Promise<MeterReading[]> {
  const rows = await getAll('meter_readings')
  return rows
    .filter((r) => !r.deleted)
    .map((r) => ({ ...r, rate_mode: normalizeRateMode(r.rate_mode) }))
    .sort(compareReadings)
}

export async function removeLastReading(): Promise<MeterReading> {
  const db = await getDb()
  const tx = db.transaction(['meter_readings', 'outbox'], 'readwrite')
  let row: MeterReading
  try {
    const allReadings = await tx.objectStore('meter_readings').getAll()
    const sorted = allReadings.filter((r) => !r.deleted).sort(compareReadings)
    if (sorted.length === 0) throw new Error('No readings to delete')
    const last = sorted[sorted.length - 1]
    row = {
      ...last,
      rate_mode: normalizeRateMode(last.rate_mode),
      deleted: true,
      updated_at: new Date().toISOString(),
    }
  } catch (err) {
    abortQuietly(tx)
    throw err
  }
  await Promise.all([
    tx.objectStore('meter_readings').put(row),
    tx.objectStore('outbox').add({
      table: 'meter_readings',
      row,
      created_at: Date.now(),
    }),
    tx.done,
  ])
  notifyOutboxChanged()
  return row
}
