import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Button } from '../../components/Button.tsx'
import { Input } from '../../components/Input.tsx'
import { Select } from '../../components/Select.tsx'
import { saveBrooder } from '../../data/powerRepo.ts'
import type { Batch, Brooder } from '../../types.ts'
import {
  applyBatchSelection,
  createBrooderFormValues,
  validateBrooderValues,
} from './powerFormHelpers.ts'
import type { BrooderFormValues } from './powerFormHelpers.ts'

interface BrooderFormProps {
  batches: Batch[]
  initial?: Brooder | null
  onSaved: (brooder: Brooder) => void
  onCancel?: () => void
}

export function BrooderForm({
  batches,
  initial,
  onSaved,
  onCancel,
}: BrooderFormProps) {
  const { farm } = useAuth()
  const [values, setValues] = useState<BrooderFormValues>(() =>
    createBrooderFormValues(initial),
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function updateField(field: keyof BrooderFormValues, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }))
    if (error) setError('')
  }

  function handleBatchChange(selectedBatchId: string) {
    setValues((prev) => applyBatchSelection(prev, selectedBatchId, batches))
    if (error) setError('')
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (!farm) {
      setError('Farm is not ready yet. Please try again.')
      return
    }
    const result = validateBrooderValues(values)
    if ('error' in result) {
      setError(result.error)
      return
    }

    setBusy(true)
    setError('')
    try {
      const saved = await saveBrooder({
        id: initial?.id,
        farm_id: farm.id,
        ...result.data,
      })
      if (!initial) setValues(createBrooderFormValues())
      onSaved(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save brooder.')
    } finally {
      setBusy(false)
    }
  }

  const batchOptions = [
    { value: '', label: 'Manual / bought chicks' },
    ...batches.map((b) => ({ value: b.id, label: b.name })),
  ]

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate>
      <Input
        label="Brooder name"
        name="brooder_name"
        type="text"
        value={values.name}
        onChange={(v) => updateField('name', v)}
      />
      <Select
        label="Batch (optional)"
        options={batchOptions}
        value={values.batchId}
        onChange={handleBatchChange}
      />
      <Input
        label="Batch name"
        name="batch_name"
        type="text"
        value={values.batchName}
        onChange={(v) => updateField('batchName', v)}
      />
      <div className="form-grid-2">
        <Input
          label="Total bulb watts"
          name="watts"
          type="number"
          value={values.watts}
          onChange={(v) => updateField('watts', v)}
        />
        <Input
          label="Hours ON per day"
          name="hours"
          type="number"
          value={values.hours}
          onChange={(v) => updateField('hours', v)}
        />
      </div>
      <Input
        label="Chicks"
        name="chicks"
        type="number"
        value={values.chicks}
        onChange={(v) => updateField('chicks', v)}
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
          {busy ? 'Saving...' : initial ? 'Update Brooder' : 'Add Brooder'}
        </Button>
      </div>
    </form>
  )
}
