import type { BatchInput } from '../../data/batchRepo.ts'
import { fmtNumber } from '../../lib/format.ts'
import type { Batch } from '../../types.ts'

export function validateHatchedCount(
  raw: string,
  eggCount: number,
): { value: number } | { error: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { error: 'Hatched count is required.' }
  if (!/^\d+$/.test(trimmed)) {
    return { error: 'Hatched count must be a whole number (0 or more).' }
  }
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value) || value < 0) {
    return { error: 'Hatched count must be a whole number (0 or more).' }
  }
  if (value > eggCount) {
    return { error: `Hatched count cannot exceed egg count (${fmtNumber(eggCount)}).` }
  }
  return { value }
}

export function hatchRatePercent(
  hatchedCount: number | null,
  eggCount: number,
): number | null {
  if (hatchedCount === null || eggCount <= 0) return null
  return Math.round((hatchedCount * 1000) / eggCount) / 10
}

export function buildHatchUpdate(batch: Batch, hatchedCount: number): BatchInput {
  return {
    id: batch.id,
    farm_id: batch.farm_id,
    name: batch.name,
    species: batch.species,
    egg_count: batch.egg_count,
    set_date: batch.set_date,
    hatched_count: hatchedCount,
    status: batch.status,
    deleted: batch.deleted,
  }
}
