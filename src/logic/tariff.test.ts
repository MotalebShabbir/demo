import { describe, expect, it } from 'vitest'
import { averageRate, RESIDENTIAL_TARIFF } from './tariff.ts'

describe('tariff', () => {
  it('stores BERC June 2026 rates in one constant', () => {
    expect(RESIDENTIAL_TARIFF.effectiveFrom).toBe('2026-06-01')
    expect(RESIDENTIAL_TARIFF.vatRate).toBe(0.05)
    expect(RESIDENTIAL_TARIFF.lifelineLimit).toBe(50)
    expect(RESIDENTIAL_TARIFF.lifelineRate).toBe(4.63)
  })

  it('matches section 12.8 examples without intermediate rounding', () => {
    // 50 * 4.63 * 1.05 / 50 = 4.8615
    expect(averageRate(50)).toBeCloseTo(4.8615, 10)
    expect(averageRate(50).toFixed(2)).toBe('4.86')

    // (75 * 5.26 + 25 * 8.50) * 1.05 / 100 = 6.3735
    expect(averageRate(100)).toBeCloseTo(6.3735, 10)
    expect(averageRate(100).toFixed(2)).toBe('6.37')

    // (75 * 5.26 + 125 * 8.50 + 50 * 9.10) * 1.05 / 250 = 8.0304
    expect(averageRate(250)).toBeCloseTo(8.0304, 10)
    expect(averageRate(250).toFixed(2)).toBe('8.03')
  })

  it('calculates higher slabs including the top tier', () => {
    // 700 units: 75*5.26 + 125*8.50 + 100*9.10 + 100*9.62 + 200*15.01 + 100*17.35 = 8066
    const expected = (8066 * 1.05) / 700
    expect(averageRate(700)).toBeCloseTo(expected, 10)
  })

  it('rejects zero, negative, or non-finite units', () => {
    expect(() => averageRate(0)).toThrow(RangeError)
    expect(() => averageRate(-10)).toThrow(RangeError)
    expect(() => averageRate(Number.NaN)).toThrow(RangeError)
    expect(() => averageRate(Number.POSITIVE_INFINITY)).toThrow(RangeError)
  })
})
