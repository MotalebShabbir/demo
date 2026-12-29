import type { Batch } from '../types.ts'
import { addDays } from '../lib/dates.ts'
import { milestones } from './schedule.ts'

type Plan = Pick<Batch, 'species' | 'set_date'>

// Hatcher is busy from lockdown until one cleaning day after hatch.
function stay(b: Plan) {
  const steps = milestones(b)
  const hatch = steps[steps.length - 1].date
  return { from: steps[steps.length - 2].date, hatch, to: addDays(hatch, 1) }
}

export function hatcherWarnings(plan: Plan, eggs: number, others: readonly Batch[], capacity: number): string[] {
  const mine = stay(plan)
  const clash = others.filter((b) => {
    if (b.deleted || b.status !== 'active' || b.hatched_count !== null) return false
    const s = stay(b)
    return s.from <= mine.to && mine.from <= s.to
  })
  const warnings: string[] = []
  const total = clash.reduce((sum, b) => sum + b.egg_count - (b.infertile_count ?? 0), eggs)
  if (capacity > 0 && total > capacity) warnings.push(`Hatcher may hold ${total} eggs, capacity is ${capacity}.`)
  const other = clash.filter((b) => stay(b).hatch !== mine.hatch)
  if (other.length) warnings.push(`Hatcher time overlaps with ${other.map((b) => b.name).join(', ')} (different hatch day, humidity clash).`)
  return warnings
}
