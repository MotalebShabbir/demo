import { describe, expect, it } from 'vitest'
import {
  parseAmountPoisha,
  splitEquallyPoisha,
  validateSplitShares,
} from './split.ts'

const shares = (...amounts: number[]) =>
  amounts.map((amount, i) => ({ batch_id: `b${i}`, amount }))

describe('split', () => {
  it('splits 100 taka between 3 batches without losing a poisha', () => {
    expect(splitEquallyPoisha(10000, 3)).toEqual([3334, 3333, 3333])
  })

  it('rejects a total too small to give every batch a share', () => {
    expect(() => splitEquallyPoisha(2, 3)).toThrow('greater than 0')
  })

  it('parses at most 2 decimals', () => {
    expect(parseAmountPoisha('10.05')).toBe(1005)
    expect(parseAmountPoisha('10.005')).toBeNull()
    expect(parseAmountPoisha('1e3')).toBeNull()
  })

  it('requires shares to add up to the total', () => {
    expect(validateSplitShares(30, shares(0.1, 0.2))).toHaveLength(2)
    expect(() => validateSplitShares(10000, shares(33.33, 33.33, 33.33))).toThrow(
      'must equal the total',
    )
  })

  it('rejects zero shares, repeated batches and a single batch', () => {
    expect(() => validateSplitShares(100, shares(1, 0))).toThrow('greater than 0')
    expect(() =>
      validateSplitShares(200, [
        { batch_id: 'b', amount: 1 },
        { batch_id: 'b', amount: 1 },
      ]),
    ).toThrow('only appear once')
    expect(() => validateSplitShares(100, shares(1))).toThrow('at least 2')
  })
})
