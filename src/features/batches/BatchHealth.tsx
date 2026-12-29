import { useState } from 'react'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Input } from '../../components/Input.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { updateBatchHealth } from '../../data/batchRepo.ts'
import { today } from '../../lib/dates.ts'
import { fmtDate } from '../../lib/format.ts'
import type { Batch } from '../../types.ts'

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part * 1000) / whole) / 10}%` : '-')

export function BatchHealth({ batch, onSaved }: { batch: Batch; onSaved: (b: Batch) => void }) {
  const [infertile, setInfertile] = useState(batch.infertile_count?.toString() ?? '')
  const [date, setDate] = useState(today())
  const [count, setCount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const deaths = batch.deaths ?? []
  const died = deaths.reduce((sum, d) => sum + d.count, 0)
  const hatched = batch.hatched_count

  async function save(patch: Parameters<typeof updateBatchHealth>[1]) {
    setError('')
    try {
      onSaved(await updateBatchHealth(batch.id, patch))
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save.')
      return false
    }
  }

  return (
    <Card title="Fertility and mortality">
      <div className="stack">
        <SummaryBox items={[
          { label: 'Infertile', value: batch.infertile_count?.toString() ?? '-' },
          { label: 'Hatch of fertile', value: hatched === null || batch.infertile_count == null ? '-' : pct(hatched, batch.egg_count - batch.infertile_count) },
          { label: 'Died', value: String(died) },
          { label: 'Alive (before sales)', value: hatched === null ? '-' : String(hatched - died) },
          { label: 'Mortality', value: pct(died, hatched ?? 0) },
        ]} />
        <Input label="Infertile eggs (candling)" name="infertile" type="number" value={infertile} onChange={setInfertile} />
        <Button variant="secondary" onClick={() => void save((c) => ({ deaths: c.deaths, infertile_count: infertile === '' ? null : Number(infertile) }))}>Save infertile</Button>
        {hatched !== null && (
          <>
            <Input label="Death date" name="death_date" type="date" value={date} onChange={setDate} />
            <Input label="Dead chicks" name="death_count" type="number" value={count} onChange={setCount} />
            <Input label="Reason (optional)" name="reason" type="text" value={reason} onChange={setReason} />
            <Button variant="secondary" onClick={() => void save((c) => ({ infertile_count: c.infertile_count, deaths: [...(c.deaths ?? []), { date: date || today(), count: Number(count), reason: reason.trim().slice(0, 100) }] })).then((ok) => { if (ok) { setCount(''); setReason('') } })}>Add deaths</Button>
          </>
        )}
        {error && <p className="tone-expense" role="alert">{error}</p>}
        {deaths.map((d, i) => (
          <div key={i} className="row" style={{ justifyContent: 'space-between' }}>
            <span>{fmtDate(d.date)} · {d.count} · {d.reason || '-'}</span>
            <Button variant="secondary" onClick={() => void save((c) => ({ infertile_count: c.infertile_count, deaths: (c.deaths ?? []).filter((_, j) => j !== i) }))}>Remove</Button>
          </div>
        ))}
      </div>
    </Card>
  )
}
