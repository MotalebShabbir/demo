import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Button } from '../../components/Button.tsx'
import { Input } from '../../components/Input.tsx'
import { saveReading } from '../../data/powerRepo.ts'
import { nowLocal } from '../../lib/dates.ts'
import { fmtNumber2 } from '../../lib/format.ts'
import type { MeterReading } from '../../types.ts'
import { formatReadingAt, validateReadingInput } from './dailyHelpers.ts'

interface ReadingFormProps {
  lastReading?: MeterReading | null
  initial?: MeterReading | null
  onSaved: (reading: MeterReading) => void
  onCancel?: () => void
}

export function ReadingForm({
  lastReading,
  initial,
  onSaved,
  onCancel,
}: ReadingFormProps) {
  const { farm } = useAuth()
  const isEdit = Boolean(initial)
  const [at, setAt] = useState(() =>
    initial ? initial.at.slice(0, 16) : nowLocal(),
  )
  const [kwh, setKwh] = useState(() =>
    initial ? String(initial.kwh) : '',
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const farmId = initial ? initial.farm_id : farm?.id ?? ''
    if (!farmId) {
      setError('Farm is not ready yet. Please try again.')
      return
    }
    const result = validateReadingInput(at, kwh, isEdit)
    if ('error' in result) {
      setError(result.error)
      return
    }

    setBusy(true)
    setError('')
    try {
      const saved = await saveReading({
        id: initial?.id,
        farm_id: farmId,
        at: initial ? initial.at : result.data.at,
        kwh: result.data.kwh,
      })
      if (!isEdit) {
        setAt(nowLocal())
        setKwh('')
      }
      onSaved(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save reading.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate>
      <Input
        label="Date and time"
        name="reading_at"
        type="datetime-local"
        value={at}
        disabled={isEdit}
        onChange={(v) => {
          setAt(v)
          if (error) setError('')
        }}
      />
      <Input
        label="Total meter reading (kWh)"
        name="reading_kwh"
        type="number"
        step="any"
        min="0"
        inputMode="decimal"
        value={kwh}
        onChange={(v) => {
          setKwh(v)
          if (error) setError('')
        }}
      />
      {error && (
        <p className="tone-expense" role="alert">
          {error}
        </p>
      )}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="primary">
          {busy ? 'Saving...' : isEdit ? 'Save change' : 'Save reading'}
        </Button>
      </div>
      {!isEdit && (
        <p className="tone-muted" style={{ fontSize: '0.85rem' }}>
          {lastReading
            ? `Last reading: ${fmtNumber2(lastReading.kwh)} kWh · ${formatReadingAt(lastReading.at)}`
            : 'Your first reading is the starting point.'}
        </p>
      )}
    </form>
  )
}
