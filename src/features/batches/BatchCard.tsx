import { Card } from '../../components/Card.tsx'
import { today } from '../../lib/dates.ts'
import { fmtDate, fmtNumber } from '../../lib/format.ts'
import { nextStep, SPECIES } from '../../logic/schedule.ts'
import type { Batch } from '../../types.ts'

interface BatchCardProps {
  batch: Batch
  onClick: () => void
}

export function BatchCard({ batch, onClick }: BatchCardProps) {
  const step = batch.status === 'closed' ? null : nextStep(batch, today())
  const speciesLabel = SPECIES[batch.species].label
  const stepText =
    batch.status === 'closed'
      ? batch.hatched_count !== null
        ? `Closed · Hatched: ${fmtNumber(batch.hatched_count)} / ${fmtNumber(batch.egg_count)}`
        : 'Closed'
      : step
        ? `Next: ${step.label} — ${fmtDate(step.date)}`
        : batch.hatched_count !== null
          ? `Hatched: ${fmtNumber(batch.hatched_count)} / ${fmtNumber(batch.egg_count)}`
          : 'All milestones completed — record hatch count'

  return (
    <Card title={batch.name} onClick={onClick}>
      <p className="tone-muted">
        {speciesLabel} · {fmtNumber(batch.egg_count)} eggs
      </p>
      <p className={step ? undefined : 'tone-muted'}>{stepText}</p>
    </Card>
  )
}
