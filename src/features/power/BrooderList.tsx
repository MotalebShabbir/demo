import { useState } from 'react'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { Modal } from '../../components/Modal.tsx'
import { fmtNumber } from '../../lib/format.ts'
import type { Brooder } from '../../types.ts'

interface BrooderListProps {
  brooders: Brooder[]
  onEdit: (brooder: Brooder) => void
  onDelete: (brooder: Brooder) => Promise<void> | void
}

export function BrooderList({ brooders, onEdit, onDelete }: BrooderListProps) {
  const [deleteTarget, setDeleteTarget] = useState<Brooder | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await onDelete(deleteTarget)
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  if (brooders.length === 0) {
    return <EmptyState text="No brooders yet. Add one above." />
  }

  return (
    <div className="stack">
      {brooders.map((brooder) => {
        const dailyKwh = Number(((brooder.watts * brooder.hours) / 1000).toFixed(2))
        return (
          <Card key={brooder.id} title={brooder.name}>
            <p className="tone-muted">Batch: {brooder.batch_name}</p>
            <p>
              {fmtNumber(brooder.watts)} W · {fmtNumber(brooder.hours)} h/day ·{' '}
              {fmtNumber(brooder.chicks)} chicks
            </p>
            <p className="tone-muted">~{fmtNumber(dailyKwh)} kWh/day</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button variant="secondary" onClick={() => onEdit(brooder)}>
                Edit
              </Button>
              <Button variant="danger" onClick={() => setDeleteTarget(brooder)}>
                Delete
              </Button>
            </div>
          </Card>
        )
      })}

      {deleteTarget && (
        <Modal
          title="Delete Brooder"
          onClose={() => {
            if (!deleting) setDeleteTarget(null)
          }}
        >
          <div className="stack">
            <p>
              Delete &quot;{deleteTarget.name}&quot; ({deleteTarget.batch_name})? Before
              removing a brooder, save a meter reading.
            </p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button
                variant="secondary"
                onClick={() => {
                  if (!deleting) setDeleteTarget(null)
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
