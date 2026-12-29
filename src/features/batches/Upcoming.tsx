import { Card } from '../../components/Card.tsx'
import { addDays, today } from '../../lib/dates.ts'
import { fmtDate } from '../../lib/format.ts'
import { milestones } from '../../logic/schedule.ts'
import type { Batch } from '../../types.ts'

export function Upcoming({ batches }: { batches: Batch[] }) {
  const now = today()
  const end = addDays(now, 7)
  const tasks = batches
    .filter((b) => b.status === 'active' && b.hatched_count === null)
    .flatMap((b) => milestones(b).map((m) => ({ ...m, batch: b })))
    .filter((m) => m.date >= now && m.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date))

  return (
    <Card title="Today and next 7 days">
      {tasks.length === 0 && <p className="tone-muted">Nothing due.</p>}
      {tasks.map((t) => (
        <p key={`${t.batch.id}-${t.key}`}>
          <strong>{t.date === now ? 'Today' : fmtDate(t.date)}</strong> · {t.batch.name}: {t.label}
        </p>
      ))}
    </Card>
  )
}
