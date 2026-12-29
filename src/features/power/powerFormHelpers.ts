import { averageRate } from '../../logic/tariff.ts'
import type { Batch, Brooder } from '../../types.ts'

export interface BrooderFormValues {
  name: string
  batchId: string
  batchName: string
  watts: string
  hours: string
  chicks: string
}

export interface ValidatedBrooderFields {
  name: string
  batch_id: string | null
  batch_name: string
  watts: number
  hours: number
  chicks: number
}

export function selectableBatches(
  batches: Batch[],
  currentBatchId?: string | null,
): Batch[] {
  return batches.filter(
    (b) => b.status === 'active' || (currentBatchId != null && b.id === currentBatchId),
  )
}

export function createBrooderFormValues(initial?: Brooder | null): BrooderFormValues {
  if (!initial) {
    return {
      name: '',
      batchId: '',
      batchName: '',
      watts: '',
      hours: '24',
      chicks: '',
    }
  }
  return {
    name: initial.name,
    batchId: initial.batch_id ?? '',
    batchName: initial.batch_name,
    watts: String(initial.watts),
    hours: String(initial.hours),
    chicks: String(initial.chicks),
  }
}

export function applyBatchSelection(
  values: BrooderFormValues,
  selectedBatchId: string,
  batches: Batch[],
): BrooderFormValues {
  if (!selectedBatchId) {
    return { ...values, batchId: '' }
  }
  const batch = batches.find((b) => b.id === selectedBatchId)
  if (!batch) {
    return { ...values, batchId: '' }
  }
  return {
    ...values,
    batchId: batch.id,
    batchName: batch.name,
    chicks: batch.hatched_count != null ? String(batch.hatched_count) : '',
  }
}

export function validateBrooderValues(
  values: BrooderFormValues,
): { data: ValidatedBrooderFields } | { error: string } {
  const name = values.name.trim()
  if (!name) return { error: 'Brooder name is required.' }

  const batch_name = values.batchName.trim()
  if (!batch_name) return { error: 'Batch name is required.' }

  const watts = Number(values.watts)
  if (!values.watts.trim() || !Number.isFinite(watts) || watts < 0) {
    return { error: 'Watts must be 0 or greater.' }
  }

  const hours = Number(values.hours)
  if (!values.hours.trim() || !Number.isFinite(hours) || hours < 0 || hours > 24) {
    return { error: 'Hours per day must be between 0 and 24.' }
  }

  const chicks = Number(values.chicks)
  if (!values.chicks.trim() || !Number.isInteger(chicks) || chicks < 0) {
    return { error: 'Chicks must be a non-negative whole number.' }
  }

  return {
    data: {
      name,
      batch_id: values.batchId.trim() || null,
      batch_name,
      watts,
      hours,
      chicks,
    },
  }
}

export function calculateRateText(
  unitsText: string,
): { rateText: string } | { error: string } {
  const units = Number(unitsText)
  if (!unitsText.trim() || !Number.isFinite(units) || units <= 0) {
    return { error: 'Units must be greater than 0.' }
  }
  return { rateText: averageRate(units).toFixed(2) }
}

export function validateRateText(
  rateText: string,
): { rate: number } | { error: string } {
  const rate = Number(rateText)
  if (!rateText.trim() || !Number.isFinite(rate) || rate <= 0) {
    return { error: 'Rate must be greater than 0.' }
  }
  return { rate }
}
