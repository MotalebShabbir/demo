import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Button } from '../../components/Button.tsx'
import { Input } from '../../components/Input.tsx'
import { Select } from '../../components/Select.tsx'
import { HatcherWarning } from './HatcherWarning.tsx'
import { saveBatch } from '../../data/batchRepo.ts'
import { today } from '../../lib/dates.ts'
import { SPECIES } from '../../logic/schedule.ts'
import type { Species } from '../../types.ts'

interface BatchFormProps {
  onSaved: () => void
}

const SPECIES_OPTIONS = (Object.keys(SPECIES) as Species[]).map((value) => ({
  value,
  label: SPECIES[value].label,
}))

export function BatchForm({ onSaved }: BatchFormProps) {
  const { farm } = useAuth()
  const [name, setName] = useState('')
  const [species, setSpecies] = useState<Species>('chicken')
  const [eggCount, setEggCount] = useState('')
  const [setDate, setSetDate] = useState(() => today())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return

    if (!farm) {
      setError('Farm is not ready yet. Please try again.')
      return
    }
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Batch name is required.')
      return
    }
    const parsedEggs = Number(eggCount)
    if (!eggCount.trim() || !Number.isInteger(parsedEggs) || parsedEggs <= 0) {
      setError('Egg count must be a positive whole number.')
      return
    }
    if (!setDate.trim()) {
      setError('Set date is required.')
      return
    }

    setBusy(true)
    setError('')
    try {
      await saveBatch({
        farm_id: farm.id,
        name: trimmedName,
        species,
        egg_count: parsedEggs,
        set_date: setDate,
      })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save batch.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate>
      <Input
        label="Name"
        name="name"
        type="text"
        value={name}
        onChange={setName}
      />
      <Select
        label="Species"
        options={SPECIES_OPTIONS}
        value={species}
        onChange={(v) => setSpecies(v as Species)}
      />
      <Input
        label="Egg count"
        name="egg_count"
        type="number"
        value={eggCount}
        onChange={setEggCount}
      />
      <Input
        label="Set date"
        name="set_date"
        type="date"
        value={setDate}
        onChange={setSetDate}
      />
      <HatcherWarning species={species} setDate={setDate} eggs={Number(eggCount)} />
      {error && (
        <p className="tone-expense" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary">
        {busy ? 'Saving...' : 'Save Batch'}
      </Button>
    </form>
  )
}
