import { useEffect, useState } from 'react'
import { Input } from '../../components/Input.tsx'
import { listBatches } from '../../data/batchRepo.ts'
import { hatcherWarnings } from '../../logic/hatcher.ts'
import type { Batch, Species } from '../../types.ts'

function read(): string {
  try { return localStorage.getItem('hatcher:capacity') ?? '' } catch { return '' }
}

export function HatcherWarning({ species, setDate, eggs }: { species: Species; setDate: string; eggs: number }) {
  const [others, setOthers] = useState<Batch[]>([])
  const [capacity, setCapacity] = useState(read)
  useEffect(() => { listBatches().then(setOthers).catch(() => {}) }, [])
  const warnings = setDate ? hatcherWarnings({ species, set_date: setDate }, eggs || 0, others, Number(capacity)) : []

  return (
    <>
      <Input label="Hatcher capacity (eggs)" name="capacity" type="number" value={capacity} onChange={(v) => {
        setCapacity(v)
        try { localStorage.setItem('hatcher:capacity', v) } catch { /* convenience only */ }
      }} />
      {warnings.map((w) => <p key={w} className="tone-expense" role="alert">{w}</p>)}
    </>
  )
}
