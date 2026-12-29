import { describe, expect, it } from 'vitest'
import { fmtDate, fmtMoney, fmtMoney2, fmtNumber, fmtNumber2 } from './format.ts'

describe('format', () => {
  it('formats numbers in English with en-IN grouping', () => {
    expect(fmtNumber(180)).toBe('180')
    expect(fmtNumber(123456)).toBe('1,23,456')
    expect(fmtNumber('1234567.5')).toBe('12,34,567.5')
    expect(fmtNumber(Number.NaN)).toBe('0')
    expect(fmtNumber('abc')).toBe('abc')
    expect(fmtNumber('')).toBe('')
  })

  it('formats numbers and money to 2 decimal places', () => {
    expect(fmtNumber2(9.6)).toBe('9.60')
    expect(fmtNumber2(123456.7)).toBe('1,23,456.70')
    expect(fmtNumber2(-0.001)).toBe('0.00')
    expect(fmtNumber2(Number.NaN)).toBe('0.00')
    expect(fmtMoney2(85.728)).toBe('৳85.73')
    expect(fmtMoney2(21.432)).toBe('৳21.43')
    expect(fmtMoney2(123456)).toBe('৳1,23,456.00')
    expect(fmtMoney2(-12.5)).toBe('−৳12.50')
    expect(fmtMoney2(-0.001)).toBe('৳0.00')
    expect(fmtMoney2(Number.POSITIVE_INFINITY)).toBe('৳0.00')
  })

  it('formats money as ৳1,23,456 without space after ৳', () => {
    expect(fmtMoney(123456)).toBe('৳1,23,456')
    expect(fmtMoney(17284)).toBe('৳17,284')
    expect(fmtMoney(-3500)).toBe('−৳3,500')
    expect(fmtMoney(0)).toBe('৳0')
    expect(fmtMoney(Number.POSITIVE_INFINITY)).toBe('৳0')
  })

  it('formats dates in English', () => {
    expect(fmtDate('2026-12-27')).toBe('27 December 2026')
    expect(fmtDate('2026-12-08')).toBe('8 December 2026')
    expect(fmtDate('2026-13-01')).toBe('2026-13-01')
    expect(fmtDate('invalid')).toBe('invalid')
  })
})
