import { useState } from 'react'
import { Button } from '../../components/Button.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { Modal } from '../../components/Modal.tsx'
import { fmtDate, fmtMoney2, fmtNumber2 } from '../../lib/format.ts'
import type { MeterReading, PowerPeriod } from '../../types.ts'
import { formatReadingAt } from './dailyHelpers.ts'

interface ReadingHistoryProps {
  readings: MeterReading[]
  periodList: PowerPeriod[]
  onEdit: (reading: MeterReading) => void
  onDeleteLast: () => Promise<void>
}

export function ReadingHistory({
  readings,
  periodList,
  onEdit,
  onDeleteLast,
}: ReadingHistoryProps) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  if (readings.length === 0) {
    return (
      <EmptyState text="No readings yet. Add your first meter reading above." />
    )
  }

  const readingById = new Map(readings.map((r) => [r.id, r]))
  const firstReading = readings[0]
  const lastReading = readings[readings.length - 1]
  const reversedPeriods = [...periodList].reverse()

  async function handleConfirmDelete() {
    if (deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await onDeleteLast()
      setConfirmOpen(false)
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Failed to delete reading.',
      )
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="stack">
      <div>
        {reversedPeriods.map((period) => {
          const closing = readingById.get(period.reading_id)
          const periodCost = period.parts.reduce((sum, p) => sum + p.cost, 0)
          return (
            <details key={period.reading_id} className="reading-details">
              <summary className="reading-summary">
                <strong>{fmtDate(period.at)}</strong>
                {period.invalid ? (
                  <span className="tone-expense">
                    Check reading ({fmtNumber2(period.units)} kWh)
                  </span>
                ) : (
                  <span className="tone-muted">
                    {fmtNumber2(period.units)} kWh · {fmtMoney2(periodCost)}
                    {period.rate_estimated ? ' (estimated)' : ''}
                  </span>
                )}
              </summary>
              <div className="reading-body">
                {period.invalid ? (
                  <>
                    <p className="tone-expense">
                      Check reading: meter reading is lower than the previous
                      reading. Excluded from totals.
                    </p>
                    <p className="tone-muted" style={{ fontSize: '0.85rem' }}>
                      Previous {fmtNumber2(period.prev_kwh)} kWh → Meter{' '}
                      {fmtNumber2(period.kwh)} kWh
                    </p>
                  </>
                ) : (
                  <>
                    <p className="tone-muted" style={{ fontSize: '0.85rem' }}>
                      Meter {fmtNumber2(period.kwh)} kWh · home / other{' '}
                      {fmtNumber2(period.other)} kWh · Rate{' '}
                      {fmtMoney2(period.rate)}/kWh
                      {period.rate_mode === 'auto'
                        ? period.rate_estimated
                          ? ' (Auto, estimated)'
                          : ' (Auto)'
                        : ''}
                    </p>
                    {period.parts.length === 0 ? (
                      <p className="tone-muted" style={{ fontSize: '0.85rem' }}>
                        No brooders in this reading.
                      </p>
                    ) : (
                      <div className="data-table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Brooder</th>
                              <th>Batch</th>
                              <th className="num">kWh</th>
                              <th className="num">৳</th>
                            </tr>
                          </thead>
                          <tbody>
                            {period.parts.map((part) => (
                              <tr key={part.id}>
                                <td>{part.name}</td>
                                <td>{part.batch_name}</td>
                                <td className="num">
                                  {fmtNumber2(part.units)}
                                </td>
                                <td className="num">
                                  {fmtMoney2(part.cost)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
                {closing && (
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <Button
                      variant="secondary"
                      onClick={() => onEdit(closing)}
                    >
                      Edit reading
                    </Button>
                  </div>
                )}
              </div>
            </details>
          )
        })}
      </div>

      <div className="reading-footer-row">
        <span className="tone-muted" style={{ fontSize: '0.85rem' }}>
          Starting reading: {fmtNumber2(firstReading.kwh)} kWh ·{' '}
          {formatReadingAt(firstReading.at)}
        </span>
        <Button variant="secondary" onClick={() => onEdit(firstReading)}>
          Edit reading
        </Button>
      </div>

      <Button
        variant="danger"
        onClick={() => {
          setDeleteError('')
          setConfirmOpen(true)
        }}
      >
        Delete last reading
      </Button>

      {confirmOpen && (
        <Modal
          title="Delete Last Reading"
          onClose={() => {
            if (!deleting) setConfirmOpen(false)
          }}
        >
          <div className="stack">
            <p>
              Delete the last reading ({formatReadingAt(lastReading.at)},{' '}
              {fmtNumber2(lastReading.kwh)} kWh)? Only the last reading can be
              deleted.
            </p>
            {deleteError && (
              <p className="tone-expense" role="alert">
                {deleteError}
              </p>
            )}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button
                variant="secondary"
                onClick={() => {
                  if (!deleting) setConfirmOpen(false)
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  void handleConfirmDelete()
                }}
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
