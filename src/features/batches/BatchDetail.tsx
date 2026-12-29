import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { Input } from '../../components/Input.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { listBatches, recordBatchHatch, setBatchStatus } from '../../data/batchRepo.ts'
import { listTransactions } from '../../data/transactionRepo.ts'
import { today } from '../../lib/dates.ts'
import { fmtDate, fmtNumber } from '../../lib/format.ts'
import { milestones, SPECIES } from '../../logic/schedule.ts'
import { subscribeSync } from '../../sync/sync.ts'
import type { Batch } from '../../types.ts'
import { BatchHealth } from './BatchHealth.tsx'
import { Electricity } from './Electricity.tsx'
import { batchFinancialItems, batchFinancials } from './batchFinancials.ts'
import type { BatchFinancials } from './batchFinancials.ts'
import { hatchRatePercent, validateHatchedCount } from './batchHatch.ts'

const EMPTY_FINANCIALS: BatchFinancials = { income: 0, expense: 0, profit: 0 }

export function BatchDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const targetId = id ?? ''
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const [batch, setBatch] = useState<Batch | null>(null)
  const [financials, setFinancials] = useState<BatchFinancials>(EMPTY_FINANCIALS)
  const [loadError, setLoadError] = useState('')
  const [hatchedInput, setHatchedInput] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusBusy, setStatusBusy] = useState(false)
  const [statusError, setStatusError] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const dirtyRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    dirtyRef.current = false
    async function load() {
      if (!targetId) {
        if (!cancelled) {
          setBatch(null)
          setFinancials(EMPTY_FINANCIALS)
          setLoadError('')
          setLoadedId(targetId)
        }
        return
      }
      try {
        const [rows, txns] = await Promise.all([
          listBatches(),
          listTransactions(),
        ])
        if (cancelled) return
        const found = rows.find((row) => row.id === targetId) ?? null
        setBatch(found)
        setFinancials(found ? batchFinancials(txns, targetId) : EMPTY_FINANCIALS)
        setHatchedInput(found?.hatched_count != null ? String(found.hatched_count) : '')
        setLoadError('')
        setError('')
        setStatus('')
        setStatusError('')
        setStatusMsg('')
      } catch (err) {
        if (!cancelled) {
          setBatch(null)
          setFinancials(EMPTY_FINANCIALS)
          setLoadError(err instanceof Error ? err.message : 'Failed to load batch.')
        }
      } finally {
        if (!cancelled) setLoadedId(targetId)
      }
    }
    void load()
    const unsub = subscribeSync((result) => {
      if ((result.pulled === 0 && result.failed.length === 0) || !targetId) return
      void Promise.all([listBatches(), listTransactions()])
        .then(([rows, txns]) => {
          if (cancelled) return
          const found = rows.find((row) => row.id === targetId) ?? null
          setBatch(found)
          setFinancials(found ? batchFinancials(txns, targetId) : EMPTY_FINANCIALS)
          if (!dirtyRef.current) {
            setHatchedInput(
              found?.hatched_count != null ? String(found.hatched_count) : '',
            )
          }
        })
        .catch(() => {})
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [targetId])

  async function handleSaveHatch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!batch || busy) return
    const result = validateHatchedCount(hatchedInput, batch.egg_count)
    if ('error' in result) {
      setError(result.error)
      setStatus('')
      return
    }
    setBusy(true)
    setError('')
    setStatus('')
    try {
      // Re-reads the latest local batch atomically so sync updates are preserved.
      const updated = await recordBatchHatch(batch.id, result.value)
      dirtyRef.current = false
      setBatch(updated)
      setHatchedInput(updated.hatched_count != null ? String(updated.hatched_count) : '')
      setStatus('Hatch count saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save hatch count.')
      void listBatches()
        .then((rows) => {
          setBatch(rows.find((row) => row.id === batch.id) ?? null)
        })
        .catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleStatus() {
    if (!batch || statusBusy) return
    const nextStatus = batch.status === 'closed' ? 'active' : 'closed'
    setStatusBusy(true)
    setStatusError('')
    setStatusMsg('')
    try {
      const updated = await setBatchStatus(batch.id, nextStatus)
      setBatch(updated)
      setStatusMsg(nextStatus === 'closed' ? 'Batch closed.' : 'Batch reopened.')
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Failed to update batch status.',
      )
      void listBatches()
        .then((rows) => {
          setBatch(rows.find((row) => row.id === batch.id) ?? null)
        })
        .catch(() => {})
    } finally {
      setStatusBusy(false)
    }
  }

  const backButton = (
    <Button variant="secondary" onClick={() => navigate('/batches')}>
      ← Back to Batches
    </Button>
  )

  if (loadedId !== targetId) return <p className="tone-muted">Loading batch...</p>
  if (loadError) {
    return (
      <div className="stack">
        {backButton}
        <p className="tone-expense" role="alert">{loadError}</p>
      </div>
    )
  }
  if (!batch) {
    return (
      <div className="stack">
        {backButton}
        <EmptyState text="Batch not found." />
      </div>
    )
  }

  const todayStr = today()
  const steps = milestones(batch)
  const rate = hatchRatePercent(batch.hatched_count, batch.egg_count)

  return (
    <div className="stack">
      {backButton}
      <Card title={batch.name}>
        <p className="tone-muted">
          {SPECIES[batch.species].label} · {fmtNumber(batch.egg_count)} eggs ·{' '}
          {batch.status === 'closed' ? 'Closed' : 'Active'}
        </p>
        <p className="tone-muted">Set date: {fmtDate(batch.set_date)}</p>
        {statusError && (
          <p className="tone-expense" role="alert">
            {statusError}
          </p>
        )}
        {statusMsg && (
          <p className="tone-income" role="status">
            {statusMsg}
          </p>
        )}
        <Button
          variant="secondary"
          disabled={statusBusy}
          onClick={() => {
            void handleToggleStatus()
          }}
        >
          {statusBusy
            ? 'Updating...'
            : batch.status === 'closed'
              ? 'Reopen'
              : 'Close batch'}
        </Button>
      </Card>
      <SummaryBox
        items={[
          {
            label: 'Hatched',
            value:
              batch.hatched_count != null
                ? `${fmtNumber(batch.hatched_count)} / ${fmtNumber(batch.egg_count)}`
                : '—',
          },
          {
            label: 'Hatch rate',
            value: rate != null ? `${fmtNumber(rate)}%` : '—',
            tone: rate != null ? 'income' : 'muted',
          },
        ]}
      />
      <Card title="Profit & Loss">
        <SummaryBox items={batchFinancialItems(financials)} />
      </Card>
      <BatchHealth key={batch.id} batch={batch} onSaved={setBatch} />
      <Electricity batchId={batch.id} />
      <Card title="Milestones">
        <div className="stack">
          {steps.map((step) => (
            <div key={step.key} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{step.label}</span>
              <span className={step.date < todayStr ? 'tone-muted' : undefined}>
                {fmtDate(step.date)}
              </span>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Record Hatch">
        <form className="stack" onSubmit={handleSaveHatch} noValidate>
          <Input
            label="Hatched count"
            name="hatched_count"
            type="number"
            value={hatchedInput}
            onChange={(value) => {
              dirtyRef.current = true
              setHatchedInput(value)
              if (error) setError('')
              if (status) setStatus('')
            }}
          />
          {error && <p className="tone-expense" role="alert">{error}</p>}
          {status && <p className="tone-income" role="status">{status}</p>}
          <Button type="submit" variant="primary">
            {busy ? 'Saving...' : 'Save Hatch Count'}
          </Button>
        </form>
      </Card>
    </div>
  )
}
