import { useState } from 'react'
import { Button } from '../../components/Button.tsx'
import { Input } from '../../components/Input.tsx'
import { today } from '../../lib/dates.ts'
import {
  monthRange,
  validateCustomRange,
  yearRange,
} from './dateRange.ts'
import type { DateRange } from './dateRange.ts'

type FilterMode = 'month' | 'year' | 'custom'

interface DateFilterProps {
  onChange: (range: DateRange) => void
}

export function DateFilter({ onChange }: DateFilterProps) {
  const [mode, setMode] = useState<FilterMode>('month')
  const [from, setFrom] = useState(() => monthRange(today()).from)
  const [to, setTo] = useState(() => monthRange(today()).to)
  const [error, setError] = useState('')

  function selectMonth() {
    const range = monthRange(today())
    setMode('month')
    setFrom(range.from)
    setTo(range.to)
    setError('')
    onChange(range)
  }

  function selectYear() {
    const range = yearRange(today())
    setMode('year')
    setFrom(range.from)
    setTo(range.to)
    setError('')
    onChange(range)
  }

  function selectCustom() {
    setMode('custom')
    setError('')
  }

  function updateCustom(nextFrom: string, nextTo: string) {
    setFrom(nextFrom)
    setTo(nextTo)
    const result = validateCustomRange(nextFrom, nextTo)
    if ('error' in result) {
      setError(result.error)
      return
    }
    setError('')
    onChange(result.range)
  }

  return (
    <div className="stack">
      <div
        className="filter-seg"
        role="group"
        aria-label="Date filter"
        style={{ flexWrap: 'wrap' }}
      >
        <Button
          variant={mode === 'month' ? 'primary' : 'secondary'}
          onClick={selectMonth}
        >
          This month
        </Button>
        <Button
          variant={mode === 'year' ? 'primary' : 'secondary'}
          onClick={selectYear}
        >
          This year
        </Button>
        <Button
          variant={mode === 'custom' ? 'primary' : 'secondary'}
          onClick={selectCustom}
        >
          Custom
        </Button>
      </div>
      {mode === 'custom' && (
        <div className="stack">
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '140px' }}>
              <Input
                label="From"
                name="from"
                type="date"
                value={from}
                onChange={(v) => updateCustom(v, to)}
              />
            </div>
            <div style={{ flex: 1, minWidth: '140px' }}>
              <Input
                label="To"
                name="to"
                type="date"
                value={to}
                onChange={(v) => updateCustom(from, v)}
              />
            </div>
          </div>
          {error && (
            <p className="tone-expense" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
