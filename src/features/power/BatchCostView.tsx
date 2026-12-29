import { Card } from '../../components/Card.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { today } from '../../lib/dates.ts'
import { fmtDate, fmtMoney2, fmtNumber, fmtNumber2 } from '../../lib/format.ts'
import { batchCosts, batchKey, periods } from '../../logic/power.ts'
import type { BatchPowerCost } from '../../logic/power.ts'
import type { Brooder, MeterReading } from '../../types.ts'

interface BatchCostViewProps {
  brooders: Brooder[]
  readings: MeterReading[]
}

const FINISH_NOTE =
  'To finish a batch, save a meter reading, then remove its brooder in Settings.'

function formatDateRange(from: string | null, to: string | null): string {
  if (!from || !to) return 'No readings yet'
  const start = fmtDate(from)
  const end = fmtDate(to)
  return start === end ? start : `${start} – ${end}`
}

function compareBatches(a: BatchPowerCost, b: BatchPowerCost): number {
  const aTo = a.to ?? ''
  const bTo = b.to ?? ''
  if (aTo !== bTo) return bTo.localeCompare(aTo)
  return a.batch_name.localeCompare(b.batch_name)
}

function BatchCostSection({
  title,
  items,
  estimatedKeys,
  emptyText,
}: {
  title: string
  items: BatchPowerCost[]
  estimatedKeys: Set<string>
  emptyText: string
}) {
  return (
    <Card title={title}>
      {items.length === 0 ? (
        <EmptyState text={emptyText} />
      ) : (
        <div className="batch-cost-list">
          {items.map((item) => (
            <div key={item.key} className="batch-cost-item">
              <div className="batch-cost-header">
                <strong>{item.batch_name}</strong>
                <span className="tone-muted" style={{ fontSize: '0.85rem' }}>
                  {formatDateRange(item.from, item.to)}
                </span>
              </div>
              <SummaryBox
                items={[
                  { label: 'Chicks', value: fmtNumber(item.chicks) },
                  { label: 'kWh', value: fmtNumber2(item.units) },
                  {
                    label: estimatedKeys.has(item.key)
                      ? 'Cost (estimated)'
                      : 'Cost',
                    value: fmtMoney2(item.cost),
                  },
                  {
                    label: '৳ per chick',
                    value:
                      item.costPerChick === null
                        ? '-'
                        : fmtMoney2(item.costPerChick),
                  },
                ]}
              />
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

export function BatchCostView({ brooders, readings }: BatchCostViewProps) {
  const hasReadings = readings.some((r) => !r.deleted)
  const periodList = periods(readings, today().slice(0, 7))
  const estimatedKeys = new Set<string>()
  for (const period of periodList) {
    if (period.invalid || !period.rate_estimated) continue
    for (const part of period.parts) {
      estimatedKeys.add(batchKey(part))
    }
  }
  const costs = batchCosts(periodList, readings, brooders).sort(compareBatches)
  const running = costs.filter((c) => c.running)
  const finished = costs.filter((c) => !c.running)

  return (
    <div className="stack">
      {!hasReadings ? (
        <EmptyState text="No readings yet. Add meter readings in Daily to see batch electricity costs." />
      ) : (
        <>
          <BatchCostSection
            title="Running"
            items={running}
            estimatedKeys={estimatedKeys}
            emptyText="No running batches."
          />
          <BatchCostSection
            title="Finished"
            items={finished}
            estimatedKeys={estimatedKeys}
            emptyText="No finished batches yet."
          />
        </>
      )}
      <p className="notice-warning" role="note">
        {FINISH_NOTE}
      </p>
    </div>
  )
}
