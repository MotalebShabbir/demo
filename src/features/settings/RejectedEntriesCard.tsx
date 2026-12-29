import { Card } from '../../components/Card.tsx'
import { fmtDate, fmtMoney, fmtNumber } from '../../lib/format.ts'
import type { SyncErrorEntry } from '../../sync/push.ts'
import type { MeterMode } from '../../types.ts'

interface RejectedEntriesCardProps {
  entries: SyncErrorEntry[]
}

const MODE_LABELS: Record<MeterMode, string> = {
  shared: 'Home and farm together',
  farm: 'Farm only',
}

function fmtDateTime(at: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(at.trim())
  return m ? `${fmtDate(m[1])} ${m[2]}` : at
}

export function RejectedEntriesCard({ entries }: RejectedEntriesCardProps) {
  if (entries.length === 0) return null

  const items = [...entries].reverse()

  return (
    <Card title={`Rejected entries (${fmtNumber(items.length)})`}>
      <div className="stack">
        {items.map((entry, index) => {
          const dividerStyle =
            index > 0
              ? {
                  borderTop: '1px solid var(--color-border)',
                  paddingTop: 'var(--space-2)',
                }
              : undefined

          return (
            <div key={`${entry.table}-${entry.seq}-${entry.id}`} style={dividerStyle}>
              <RejectedItem entry={entry} />
              <p className="tone-expense">
                Reason: {entry.message} ({entry.code})
              </p>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function RejectedItem({ entry }: { entry: SyncErrorEntry }) {
  switch (entry.table) {
    case 'transactions':
      return entry.row ? (
        <div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{entry.row.description}</strong>
            <strong>{fmtMoney(entry.row.amount)}</strong>
          </div>
          <p className="tone-muted">Transaction · {fmtDate(entry.row.date)}</p>
        </div>
      ) : (
        <FallbackItem label="Transaction" id={entry.id} />
      )
    case 'batches':
      return entry.row ? (
        <div>
          <strong>{entry.row.name}</strong>
          <p className="tone-muted">Batch</p>
        </div>
      ) : (
        <FallbackItem label="Batch" id={entry.id} />
      )
    case 'brooders':
      return entry.row ? (
        <div>
          <strong>{entry.row.name}</strong>
          <p className="tone-muted">
            Brooder · {entry.row.batch_name}
            {entry.row.deleted ? ' (delete)' : ''}
          </p>
        </div>
      ) : (
        <FallbackItem label="Brooder" id={entry.id} />
      )
    case 'meter_readings':
      return entry.row ? (
        <div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{fmtDateTime(entry.row.at)}</strong>
            <strong>{fmtNumber(entry.row.kwh)} kWh</strong>
          </div>
          <p className="tone-muted">
            Meter reading{entry.row.deleted ? ' (delete)' : ''}
          </p>
        </div>
      ) : (
        <FallbackItem label="Meter reading" id={entry.id} />
      )
    case 'power_settings':
      return entry.row ? (
        <div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>Power settings</strong>
            <strong>{fmtMoney(entry.row.rate)}/kWh</strong>
          </div>
          <p className="tone-muted">
            {MODE_LABELS[entry.row.meter_mode]}
            {entry.row.deleted ? ' (delete)' : ''}
          </p>
        </div>
      ) : (
        <FallbackItem label="Power settings" id={entry.id} />
      )
  }
}

function FallbackItem({ label, id }: { label: string; id: string }) {
  return (
    <div>
      <strong>{label}</strong>
      <p className="tone-muted">ID: {id}</p>
    </div>
  )
}
