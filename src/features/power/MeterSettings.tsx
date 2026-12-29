import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Input } from '../../components/Input.tsx'
import { Select } from '../../components/Select.tsx'
import { savePowerSettings } from '../../data/powerRepo.ts'
import { fmtDate } from '../../lib/format.ts'
import { RESIDENTIAL_TARIFF } from '../../logic/tariff.ts'
import type { MeterMode, PowerSettings, RateMode } from '../../types.ts'
import { calculateRateText, validateRateText } from './powerFormHelpers.ts'

interface MeterSettingsProps {
  settings: PowerSettings
  onSaved: (settings: PowerSettings) => void
}

const METER_MODE_OPTIONS = [
  { value: 'shared', label: 'Home and farm together' },
  { value: 'farm', label: 'Farm only' },
]

const RATE_MODE_OPTIONS = [
  { value: 'fixed', label: 'Fixed rate' },
  { value: 'auto', label: 'Auto (monthly bill slab)' },
]

export function MeterSettings({ settings, onSaved }: MeterSettingsProps) {
  const [meterMode, setMeterMode] = useState<MeterMode>(settings.meter_mode)
  const [rateMode, setRateMode] = useState<RateMode>(
    settings.rate_mode === 'auto' ? 'auto' : 'fixed',
  )
  const [rateText, setRateText] = useState(() => String(settings.rate))
  const [calcUnits, setCalcUnits] = useState('')
  const [calcNote, setCalcNote] = useState('')
  const [calcError, setCalcError] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const dirtyRef = useRef(false)
  const farmIdRef = useRef(settings.farm_id)

  useEffect(() => {
    if (farmIdRef.current !== settings.farm_id) {
      farmIdRef.current = settings.farm_id
      dirtyRef.current = false
    }
    if (!dirtyRef.current) {
      setMeterMode(settings.meter_mode)
      setRateMode(settings.rate_mode === 'auto' ? 'auto' : 'fixed')
      setRateText(String(settings.rate))
    }
  }, [settings])

  function handleModeChange(value: string) {
    dirtyRef.current = true
    setMeterMode(value as MeterMode)
    if (error) setError('')
    if (status) setStatus('')
  }

  function handleRateModeChange(value: string) {
    dirtyRef.current = true
    setRateMode(value === 'auto' ? 'auto' : 'fixed')
    if (error) setError('')
    if (status) setStatus('')
  }

  function handleRateChange(value: string) {
    dirtyRef.current = true
    setRateText(value)
    if (calcNote) setCalcNote('')
    if (error) setError('')
    if (status) setStatus('')
  }

  function handleCalculate() {
    const result = calculateRateText(calcUnits)
    if ('error' in result) {
      setCalcError(result.error)
      setCalcNote('')
      return
    }
    dirtyRef.current = true
    setRateText(result.rateText)
    setCalcError('')
    setError('')
    setStatus('')
    setCalcNote(`Calculated rate: ৳${result.rateText}/kWh. Press Save Settings to apply.`)
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const result = validateRateText(rateText)
    if ('error' in result) {
      setError(result.error)
      setStatus('')
      return
    }

    setBusy(true)
    setError('')
    setStatus('')
    try {
      const saved = await savePowerSettings({
        id: settings.farm_id,
        farm_id: settings.farm_id,
        rate: result.rate,
        meter_mode: meterMode,
        rate_mode: rateMode,
      })
      dirtyRef.current = false
      setMeterMode(saved.meter_mode)
      setRateMode(saved.rate_mode)
      setRateText(String(saved.rate))
      setCalcNote('')
      setStatus('Settings saved.')
      onSaved(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Meter Settings">
      <form className="stack" onSubmit={handleSave} noValidate>
        <Select
          label="Meter"
          options={METER_MODE_OPTIONS}
          value={meterMode}
          onChange={handleModeChange}
        />
        <Select
          label="Rate mode"
          options={RATE_MODE_OPTIONS}
          value={rateMode}
          onChange={handleRateModeChange}
        />
        {rateMode === 'auto' && (
          <p className="tone-muted" style={{ fontSize: '0.85rem' }}>
            Uses each calendar month&apos;s total meter units with the residential
            tariff slab. The current month is marked as estimated. Fixed rate
            below is used as fallback if monthly units are 0.
          </p>
        )}
        <Input
          label="Price per unit (with VAT)"
          name="rate"
          type="number"
          value={rateText}
          onChange={handleRateChange}
        />
        {calcNote && (
          <p className="tone-muted" role="status">
            {calcNote}
          </p>
        )}
        {error && (
          <p className="tone-expense" role="alert">
            {error}
          </p>
        )}
        {status && (
          <p className="tone-income" role="status">
            {status}
          </p>
        )}
        <Button type="submit" variant="primary">
          {busy ? 'Saving...' : 'Save Settings'}
        </Button>
      </form>

      <div className="stack" style={{ paddingTop: 'var(--space-2)', borderTop: '1px solid var(--color-border)' }}>
        <p className="field-label">Rate calculator</p>
        <p className="tone-muted" style={{ fontSize: '0.85rem' }}>
          {RESIDENTIAL_TARIFF.name}, effective {fmtDate(RESIDENTIAL_TARIFF.effectiveFrom)}.
          Excludes demand charge and meter rent.
        </p>
        <Input
          label="Monthly units (kWh)"
          name="calc_units"
          type="number"
          value={calcUnits}
          onChange={(v) => {
            setCalcUnits(v)
            if (calcError) setCalcError('')
          }}
        />
        {calcError && (
          <p className="tone-expense" role="alert">
            {calcError}
          </p>
        )}
        <Button variant="secondary" onClick={handleCalculate}>
          Calculate rate
        </Button>
      </div>
    </Card>
  )
}
