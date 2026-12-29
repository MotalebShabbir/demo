import type { Batch } from '../../types.ts'

export function filterBatches(batches: Batch[], query: string): Batch[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return batches
  return batches.filter((b) => b.name.toLowerCase().includes(needle))
}
