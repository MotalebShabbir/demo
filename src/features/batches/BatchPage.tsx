import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/Button.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { Modal } from '../../components/Modal.tsx'
import { listBatches } from '../../data/batchRepo.ts'
import type { Batch, BatchStatus } from '../../types.ts'
import { BatchCard } from './BatchCard.tsx'
import { Upcoming } from './Upcoming.tsx'
import { BatchForm } from './BatchForm.tsx'

const BATCH_TABS: { key: BatchStatus; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'closed', label: 'Closed' },
]

export function BatchPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<BatchStatus>('active')
  const [batches, setBatches] = useState<Batch[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)

  const refreshBatches = useCallback(async () => {
    setError('')
    try {
      const rows = await listBatches()
      setBatches(rows)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load batches.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const rows = await listBatches()
        if (!cancelled) {
          setBatches(rows)
          setError('')
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load batches.',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  function handleSaved() {
    setShowForm(false)
    void refreshBatches()
  }

  const visibleBatches = batches.filter((batch) => batch.status === tab)

  return (
    <div className="stack">
      <Button variant="primary" onClick={() => setShowForm(true)}>
        + New Batch
      </Button>

      <Upcoming batches={batches} />
      <div className="tabs tabs-2" role="tablist" aria-label="Batch status">
        {BATCH_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={tab === item.key ? 'tab active' : 'tab'}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <p className="tone-expense" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="tone-muted">Loading batches...</p>
      ) : visibleBatches.length === 0 ? (
        <EmptyState
          text={
            tab === 'active'
              ? 'No active batches yet. Tap + New Batch to add one.'
              : 'No closed batches yet.'
          }
        />
      ) : (
        <div role="tabpanel" className="stack">
          {visibleBatches.map((batch) => (
            <BatchCard
              key={batch.id}
              batch={batch}
              onClick={() => navigate(`/batches/${batch.id}`)}
            />
          ))}
        </div>
      )}

      {showForm && (
        <Modal title="New Batch" onClose={() => setShowForm(false)}>
          <BatchForm onSaved={handleSaved} />
        </Modal>
      )}
    </div>
  )
}
