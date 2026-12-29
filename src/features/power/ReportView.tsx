import { useState } from 'react'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { addDays, today } from '../../lib/dates.ts'
import { fmtDate, fmtMoney2, fmtNumber, fmtNumber2 } from '../../lib/format.ts'
import { periods, report, weekStart } from '../../logic/power.ts'
import type { ReportRange } from '../../logic/power.ts'
import type { MeterReading } from '../../types.ts'
import { formatMonthLabel } from './dailyHelpers.ts'

interface ReportViewProps {
  readings: MeterReading[]
  defaultRange?: ReportRange
}

const RANGE_OPTIONS: { key: ReportRange; label: string }[] = [
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'all', label: 'All time' },
]

function formatGroupTitle(key: string, range: ReportRange): string {
  if (range === 'all') return 'All time'
  if (range === 'month') return formatMonthLabel(key) || key
  return `${fmtDate(key)} – ${fmtDate(addDays(key, 6))}`
}

export function ReportView({
  readings,
  defaultRange = 'week',
}: ReportViewProps) {
  const [range, setRange] = useState<ReportRange>(defaultRange)
  const hasReadings = readings.some((r) => !r.deleted)
  const periodList = periods(readings, today().slice(0, 7))
  const estimatedGroups = new Set<string>()
  for (const period of periodList) {
    if (period.invalid || !period.rate_estimated) continue
    const gKey =
      range === 'all'
        ? 'all'
        : range === 'month'
          ? period.at.slice(0, 7)
          : weekStart(period.at.slice(0, 10))
    estimatedGroups.add(gKey)
  }
  const groups = report(periodList, range)

  return (
    <div className="stack">
      <div
        className="row"
        role="group"
        aria-label="Report range"
        style={{ flexWrap: 'wrap' }}
      >
        {RANGE_OPTIONS.map((option) => (
          <Button
            key={option.key}
            variant={range === option.key ? 'primary' : 'secondary'}
            onClick={() => setRange(option.key)}
          >
            {option.label}
          </Button>
        ))}
      </div>

      {!hasReadings ? (
        <EmptyState text="No readings yet. Add meter readings in Daily to see electricity reports." />
      ) : groups.length === 0 ? (
        <EmptyState text="No reading periods yet. Save another meter reading in Daily to see reports." />
      ) : (
        groups.map((group) => {
          const title = formatGroupTitle(group.key, range)
          const cardTitle = estimatedGroups.has(group.key)
            ? `${title} (estimated)`
            : title
          return (
          <Card key={group.key} title={cardTitle}>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th className="num">kWh</th>
                    <th className="num">Cost</th>
                    <th className="num">Chicks</th>
                    <th className="num">৳ per chick</th>
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.batch_name}</td>
                      <td className="num">{fmtNumber2(row.units)}</td>
                      <td className="num">{fmtMoney2(row.cost)}</td>
                      <td className="num">{fmtNumber(row.chicks)}</td>
                      <td className="num">
                        {row.costPerChick === null
                          ? '-'
                          : fmtMoney2(row.costPerChick)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          )
        })
      )}
    </div>
  )
}
