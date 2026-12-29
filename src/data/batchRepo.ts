import { addDays } from '../lib/dates.ts'
import { fmtNumber } from '../lib/format.ts'
import type { Batch, BatchStatus, Species } from '../types.ts'
import { getAll, putWithOutbox, runWithOutbox } from './db.ts'

const VALID_SPECIES = new Set<Species>(['chicken', 'quail', 'duck'])
const VALID_BATCH_STATUS = new Set<BatchStatus>(['active', 'closed'])
const MAX_EGG_COUNT = 100000

export const DEFAULT_BATCH_STATUS: BatchStatus = 'active'

export function normalizeBatchStatus(raw: unknown): BatchStatus {
  return raw === 'closed' ? 'closed' : DEFAULT_BATCH_STATUS
}

export type BatchInput = Omit<
  Batch,
  'id' | 'hatched_count' | 'status' | 'updated_at' | 'deleted'
> &
  Partial<
    Pick<Batch, 'id' | 'hatched_count' | 'status' | 'updated_at' | 'deleted'>
  >

function validateBatch(input: BatchInput): Batch {
  const farm_id = input.farm_id.trim()
  if (!farm_id) throw new Error('Farm ID is required')

  const name = input.name.trim()
  if (!name) throw new Error('Batch name is required')

  if (!VALID_SPECIES.has(input.species)) {
    throw new Error('Invalid species')
  }

  if (!Number.isInteger(input.egg_count) || input.egg_count <= 0) {
    throw new Error('Egg count must be a positive whole number')
  }
  if (input.egg_count > MAX_EGG_COUNT) {
    throw new Error(`Egg count cannot exceed ${fmtNumber(MAX_EGG_COUNT)}`)
  }

  const set_date = addDays(input.set_date, 0)

  const hatched_count = input.hatched_count ?? null
  if (
    hatched_count !== null &&
    (!Number.isInteger(hatched_count) ||
      hatched_count < 0 ||
      hatched_count > input.egg_count)
  ) {
    throw new Error('Hatched count must be between 0 and egg count')
  }

  const status = input.status ?? DEFAULT_BATCH_STATUS
  if (!VALID_BATCH_STATUS.has(status)) {
    throw new Error('Invalid batch status')
  }

  const infertile_count = input.infertile_count ?? null
  if (infertile_count !== null && (!Number.isInteger(infertile_count) || infertile_count < 0 || infertile_count + (hatched_count ?? 0) > input.egg_count)) {
    throw new Error('Infertile plus hatched cannot exceed egg count')
  }
  const deaths = input.deaths ?? []
  if (deaths.some((d) => !Number.isInteger(d.count) || d.count <= 0)) {
    throw new Error('Death count must be a positive whole number')
  }
  if (deaths.reduce((sum, d) => sum + d.count, 0) > (hatched_count ?? 0)) {
    throw new Error('Deaths cannot exceed hatched chicks')
  }

  return {
    infertile_count,
    deaths,
    id: input.id?.trim() || crypto.randomUUID(),
    farm_id,
    name,
    species: input.species,
    egg_count: input.egg_count,
    set_date,
    hatched_count,
    status,
    updated_at: input.updated_at?.trim() || new Date().toISOString(),
    deleted: input.deleted ?? false,
  }
}

export async function saveBatch(input: BatchInput): Promise<Batch> {
  const batch = validateBatch(input)
  return putWithOutbox('batches', batch)
}

export async function recordBatchHatch(
  batchId: string,
  hatchedCount: number,
): Promise<Batch> {
  return runWithOutbox('batches', (existing) => {
    const current = existing.find((row) => row.id === batchId)
    if (!current || current.deleted) {
      throw new Error('Batch not found')
    }
    return validateBatch({
      ...current,
      hatched_count: hatchedCount,
      status: normalizeBatchStatus(current.status),
      updated_at: undefined,
    })
  })
}

export async function setBatchStatus(
  batchId: string,
  status: BatchStatus,
): Promise<Batch> {
  if (!VALID_BATCH_STATUS.has(status)) {
    throw new Error('Invalid batch status')
  }
  return runWithOutbox('batches', (existing) => {
    const current = existing.find((row) => row.id === batchId)
    if (!current || current.deleted) {
      throw new Error('Batch not found')
    }
    return validateBatch({
      ...current,
      status,
      updated_at: undefined,
    })
  })
}

export async function updateBatchHealth(
  batchId: string,
  patch: (current: Batch) => Pick<Batch, 'infertile_count' | 'deaths'>,
): Promise<Batch> {
  return runWithOutbox('batches', (existing) => {
    const current = existing.find((row) => row.id === batchId)
    if (!current || current.deleted) throw new Error('Batch not found')
    return validateBatch({
      ...current,
      ...patch(current),
      status: normalizeBatchStatus(current.status),
      updated_at: undefined,
    })
  })
}

export async function listBatches(): Promise<Batch[]> {
  const rows = await getAll('batches')
  return rows
    .filter((row) => !row.deleted)
    .map((row) => ({
      ...row,
      status: normalizeBatchStatus(row.status),
    }))
    .sort(
      (a, b) =>
        b.set_date.localeCompare(a.set_date) ||
        b.updated_at.localeCompare(a.updated_at),
    )
}
