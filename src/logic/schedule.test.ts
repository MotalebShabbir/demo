import { describe, expect, it } from 'vitest'
import { addDays, today } from '../lib/dates.ts'
import { milestones, nextStep } from './schedule.ts'

describe('dates', () => {
  it('returns today in local YYYY-MM-DD format', () => {
    const now = new Date()
    const expected = [
      String(now.getFullYear()).padStart(4, '0'),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-')

    expect(today()).toBe(expected)
  })

  it('adds days across months, leap years, years, and negative offsets', () => {
    expect(addDays('2026-12-08', 7)).toBe('2026-12-15')
    expect(addDays('2026-12-08', 28)).toBe('2027-01-05')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDays('2026-01-02', -3)).toBe('2025-12-30')
  })

  it('throws on invalid date strings or non-integer offsets', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError)
    expect(() => addDays('08-12-2026', 1)).toThrow(RangeError)
    expect(() => addDays('2026-12-08', 1.5)).toThrow(RangeError)
  })
})

describe('schedule', () => {
  it('calculates chicken milestones for 2026-12-08', () => {
    const steps = milestones({ species: 'chicken', set_date: '2026-12-08' })

    expect(steps.map((s) => s.date)).toEqual([
      '2026-12-15',
      '2026-12-22',
      '2026-12-26',
      '2026-12-29',
    ])
    expect(steps.map((s) => s.key)).toEqual([
      'candle_1',
      'candle_2',
      'lockdown',
      'hatch',
    ])
  })

  it('calculates quail milestones', () => {
    const steps = milestones({ species: 'quail', set_date: '2026-12-08' })

    expect(steps.map((s) => s.date)).toEqual([
      '2026-12-15',
      '2026-12-23',
      '2026-12-26',
    ])
  })

  it('calculates duck milestones across year boundary', () => {
    const steps = milestones({ species: 'duck', set_date: '2026-12-08' })

    expect(steps.map((s) => s.date)).toEqual([
      '2026-12-15',
      '2026-12-22',
      '2027-01-02',
      '2027-01-05',
    ])
  })

  it('returns the next upcoming or current step, or null after hatch', () => {
    const batch = { species: 'chicken' as const, set_date: '2026-12-08' }

    expect(nextStep(batch, '2026-12-08')?.date).toBe('2026-12-15')
    expect(nextStep(batch, '2026-12-15')?.date).toBe('2026-12-15')
    expect(nextStep(batch, '2026-12-16')?.date).toBe('2026-12-22')
    expect(nextStep(batch, '2026-12-29')?.key).toBe('hatch')
    expect(nextStep(batch, '2026-12-30')).toBeNull()
  })
})
