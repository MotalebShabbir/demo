export interface TariffSlab {
  size: number
  rate: number
}

export const RESIDENTIAL_TARIFF = {
  name: 'Residential LT-A (BERC)',
  effectiveFrom: '2026-06-01',
  lifelineLimit: 50,
  lifelineRate: 4.63,
  slabs: [
    { size: 75, rate: 5.26 },
    { size: 125, rate: 8.5 },
    { size: 100, rate: 9.1 },
    { size: 100, rate: 9.62 },
    { size: 200, rate: 15.01 },
    { size: Infinity, rate: 17.35 },
  ] as readonly TariffSlab[],
  vatRate: 0.05,
} as const

export function averageRate(units: number): number {
  if (!Number.isFinite(units) || units <= 0) {
    throw new RangeError('Units must be greater than 0.')
  }

  let energyCost = 0
  if (units <= RESIDENTIAL_TARIFF.lifelineLimit) {
    energyCost = units * RESIDENTIAL_TARIFF.lifelineRate
  } else {
    let left = units
    for (const slab of RESIDENTIAL_TARIFF.slabs) {
      if (left <= 0) break
      const taken = Math.min(left, slab.size)
      energyCost += taken * slab.rate
      left -= taken
    }
  }

  return (energyCost * (1 + RESIDENTIAL_TARIFF.vatRate)) / units
}
