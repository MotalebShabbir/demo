import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../../components/Button.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { Modal } from '../../components/Modal.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { useToast } from '../../components/Toast.tsx'
import { listBatches } from '../../data/batchRepo.ts'
import {
  listTransactions,
  reverseTransactionGroup,
} from '../../data/transactionRepo.ts'
import { downloadCsv } from '../../export/csv.ts'
import { today } from '../../lib/dates.ts'
import { fmtMoney } from '../../lib/format.ts'
import { signedAmount, totals } from '../../logic/cash.ts'
import { canEdit } from '../../logic/edit.ts'
import type { Totals, Transaction } from '../../types.ts'
import { Input } from '../../components/Input.tsx'
import { fmtMoney2 } from '../../lib/format.ts'
import { Link } from 'react-router'
import { Pick } from '../reports/Pick.tsx'
import { filterTx, sums } from '../reports/report.ts'
import type { Filter } from '../reports/report.ts'
import { TX_TYPE_LABELS } from './txLabels.ts'
import { AccountsCard } from './AccountsCard.tsx'
import { DateFilter } from './DateFilter.tsx'
import { monthRange } from './dateRange.ts'
import type { DateRange } from './dateRange.ts'
import { EntryForm } from './EntryForm.tsx'
import { buildLedgerCsvRows } from './ledgerCsv.ts'
import { LedgerRow } from './LedgerRow.tsx'

const EMPTY_TOTALS: Totals = { cash: 0, income: 0, expense: 0, asset: 0 }

async function fetchLedgerData(range: DateRange) {
  const [filtered, upToEnd, batches] = await Promise.all([
    listTransactions(range.from, range.to),
    listTransactions(undefined, range.to),
    listBatches(),
  ])
  const periodTotals = totals(filtered)
  const cumulativeTotals = totals(upToEnd)
  const batchNames = new Map(batches.map((b) => [b.id, b.name]))
  return {
    rows: filtered,
    summary: {
      cash: cumulativeTotals.cash,
      income: periodTotals.income,
      expense: periodTotals.expense,
      asset: cumulativeTotals.asset,
    },
    batchNames,
  }
}

export function LedgerPage() {
  const showToast = useToast()
  const requestIdRef = useRef(0)
  const [range, setRange] = useState<DateRange>(() => monthRange(today()))
  const [txns, setTxns] = useState<Transaction[]>([])
  const [summary, setSummary] = useState<Totals>(EMPTY_TOTALS)
  const [batchNames, setBatchNames] = useState<Map<string, string>>(new Map())
  const [filter, setFilter] = useState<Filter>({})
  const shown = filterTx(txns, filter)
  const shownSums = sums(shown)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showEntry, setShowEntry] = useState(false)
  const [reverseTarget, setReverseTarget] = useState<Transaction | null>(null)
  const [reversing, setReversing] = useState(false)
  const [editRows, setEditRows] = useState<Transaction[] | null>(null)

  const refresh = useCallback(async (targetRange: DateRange) => {
    const reqId = ++requestIdRef.current
    try {
      const data = await fetchLedgerData(targetRange)
      if (reqId !== requestIdRef.current) return
      setTxns(data.rows)
      setSummary(data.summary)
      setBatchNames(data.batchNames)
      setError('')
    } catch (err) {
      if (reqId !== requestIdRef.current) return
      setError(err instanceof Error ? err.message : 'Failed to load ledger.')
    } finally {
      if (reqId === requestIdRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const reqId = ++requestIdRef.current

    async function load() {
      try {
        const data = await fetchLedgerData(range)
        if (cancelled || reqId !== requestIdRef.current) return
        setTxns(data.rows)
        setSummary(data.summary)
        setBatchNames(data.batchNames)
        setError('')
      } catch (err) {
        if (cancelled || reqId !== requestIdRef.current) return
        setError(err instanceof Error ? err.message : 'Failed to load ledger.')
      } finally {
        if (!cancelled && reqId === requestIdRef.current) setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [range])

  function handleSaved() {
    setShowEntry(false)
    setEditRows(null)
    void refresh(range)
  }

  function handleExportCsv() {
    if (txns.length === 0) {
      showToast('No entries to export.')
      return
    }
    const rows = buildLedgerCsvRows(shown, batchNames)
    downloadCsv(`ledger-${range.from}-to-${range.to}.csv`, rows)
  }

  async function handleConfirmReverse() {
    if (!reverseTarget || reversing) return
    setReversing(true)
    try {
      const reversed = await reverseTransactionGroup(reverseTarget)
      setReverseTarget(null)
      showToast(
        reversed.length > 1 ? 'Split group reversed.' : 'Entry reversed.',
      )
      await refresh(range)
    } catch (err) {
      setReverseTarget(null)
      showToast(err instanceof Error ? err.message : 'Failed to reverse entry.')
    } finally {
      setReversing(false)
    }
  }

  const reverseGroupRows =
    reverseTarget?.group_id
      ? txns.filter(
          (row) =>
            !row.reverses_id && row.group_id === reverseTarget.group_id,
        )
      : []
  const reverseGroupTotalPoisha = reverseGroupRows.reduce(
    (sum, row) => sum + Math.round(signedAmount(row) * 100),
    0,
  )

  return (
    <div className="stack">
      <DateFilter onChange={setRange} />
      <div className="form-grid-2 filter-panel">
        <Pick label="Type" value={filter.type ?? ''} onChange={(type) => setFilter({ ...filter, type })} options={Object.entries(TX_TYPE_LABELS)} />
        <Pick label="Batch" value={filter.batch ?? ''} onChange={(batch) => setFilter({ ...filter, batch })} options={[['none', 'No batch'], ...[...batchNames]]} />
        <Input label="Search" name="search" type="search" value={filter.query ?? ''} onChange={(query) => setFilter({ ...filter, query })} />
      </div>
      <p className="tone-muted">{shownSums.count} rows · In {fmtMoney2(shownSums.in)} · Out {fmtMoney2(shownSums.out)}</p>
      <SummaryBox
        items={[
          { label: 'Cash', value: fmtMoney(summary.cash), tone: summary.cash < 0 ? 'expense' : undefined },
          { label: 'Income', value: fmtMoney(summary.income), tone: 'income' },
          { label: 'Expense', value: fmtMoney(summary.expense), tone: 'expense' },
          { label: 'Asset', value: fmtMoney(summary.asset) },
        ]}
      />
      <Link to="/loans">Loans and installments</Link>
      <div className="row ledger-actions">
        <div className="fab">
          <Button variant="primary" onClick={() => setShowEntry(true)}>+ Entry</Button>
        </div>
        <Button variant="secondary" onClick={handleExportCsv}>CSV</Button>
      </div>
      {error && <p className="tone-expense" role="alert">{error}</p>}
      {loading ? (
        <p className="tone-muted">Loading ledger...</p>
      ) : txns.length === 0 ? (
        <EmptyState text="No entries for this period." />
      ) : (
        <div className="stack">
          {shown.map((tx) => (
            <LedgerRow
              key={tx.id}
              tx={tx}
              batchName={tx.batch_id ? batchNames.get(tx.batch_id) : undefined}
              onReverse={setReverseTarget}
              onEdit={canEdit(tx, txns) && !tx.loan && tx.type !== 'loan_open'
                ? (t) => setEditRows(t.group_id ? txns.filter((r) => !r.reverses_id && r.group_id === t.group_id) : [t])
                : undefined}
            />
          ))}
        </div>
      )}
      <AccountsCard changed={txns} onSaved={handleSaved} />
      {showEntry && (
        <Modal title="New Entry" onClose={() => setShowEntry(false)}>
          <EntryForm onSaved={handleSaved} />
        </Modal>
      )}
      {editRows && (
        <Modal title="Edit Entry" onClose={() => setEditRows(null)}>
          <EntryForm editing={editRows} onSaved={handleSaved} />
        </Modal>
      )}
      {reverseTarget && (
        <Modal
          title={reverseTarget.group_id ? 'Reverse Split Group' : 'Reverse Entry'}
          onClose={() => { if (!reversing) setReverseTarget(null) }}
        >
          <div className="stack">
            <p>
              {reverseTarget.group_id
                ? `Reverse all ${reverseGroupRows.length} split entries for "${reverseTarget.description}" (${fmtMoney(reverseGroupTotalPoisha / 100)})? This adds offsetting entries for the entire group and cannot be undone.`
                : `Reverse "${reverseTarget.description}" (${fmtMoney(signedAmount(reverseTarget))})? This adds an offsetting entry and cannot be undone.`}
            </p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button variant="secondary" onClick={() => { if (!reversing) setReverseTarget(null) }}>Cancel</Button>
              <Button variant="danger" onClick={() => { void handleConfirmReverse() }}>
                {reversing ? 'Reversing...' : 'Confirm Reverse'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
