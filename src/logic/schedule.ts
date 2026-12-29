import { addDays } from '../lib/dates.ts'
import type { Batch, Milestone, Species } from '../types.ts'

export interface SpeciesStep {
  key: string
  label: string
  day: number
}

export interface SpeciesConfig {
  label: string
  steps: SpeciesStep[]
}

export const SPECIES: Record<Species, SpeciesConfig> = {
  chicken: {
    label: 'Chicken',
    steps: [
      { key: 'candle_1', label: 'Candling (Day 7)', day: 7 },
      { key: 'candle_2', label: 'Candling (Day 14)', day: 14 },
      { key: 'lockdown', label: 'Lockdown', day: 18 },
      { key: 'hatch', label: 'Hatch', day: 21 },
    ],
  },
  quail: {
    label: 'Quail',
    steps: [
      { key: 'candle_1', label: 'Candling (Day 7)', day: 7 },
      { key: 'lockdown', label: 'Lockdown', day: 15 },
      { key: 'hatch', label: 'Hatch', day: 18 },
    ],
  },
  duck: {
    label: 'Duck',
    steps: [
      { key: 'candle_1', label: 'Candling (Day 7)', day: 7 },
      { key: 'candle_2', label: 'Candling (Day 14)', day: 14 },
      { key: 'lockdown', label: 'Lockdown', day: 25 },
      { key: 'hatch', label: 'Hatch', day: 28 },
    ],
  },
}

export function milestones(batch: Pick<Batch, 'species' | 'set_date'>): Milestone[] {
  return SPECIES[batch.species].steps.map((step) => ({
    key: step.key,
    label: step.label,
    date: addDays(batch.set_date, step.day),
  }))
}

export function nextStep(
  batch: Pick<Batch, 'species' | 'set_date'>,
  todayStr: string,
): Milestone | null {
  return milestones(batch).find((step) => step.date >= todayStr) ?? null
}
