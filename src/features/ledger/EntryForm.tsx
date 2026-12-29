import { useEffect, useId, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Button } from '../../components/Button.tsx'
import { Input } from '../../components/Input.tsx'
import { Select } from '../../components/Select.tsx'
import { listBatches } from '../../data/batchRepo.ts'
import {
  saveSplitTransaction,
  saveTransaction,
  listTransactions,
} from '../../data/transactionRepo.ts'
import { addDays, today } from '../../lib/dates.ts'
import { fmtMoney2 } from '../../lib/format.ts'
import {
  parseAmountPoisha,
  poishaToAmount,
  poishaToString,
  splitEquallyPoisha,
} from '../../logic/split.ts'
import { ACCOUNTS } from '../../logic/accounts.ts'
import type { Account, Batch, Transaction, TxType } from '../../types.ts'
import { CATEGORIES } from '../reports/categories.ts'
import { Pick } from '../reports/Pick.tsx'
import { BatchPicker } from './BatchPicker.tsx'
import { TX_TYPE_LABELS } from './txLabels.ts'

interface EntryFormProps {
  onSaved: () => void
  /** rows being corrected: one entry, or every row of a split */
  editing?: Transaction[]
}

const TX_TYPE_OPTIONS = (Object.keys(TX_TYPE_LABELS) as TxType[]).filter((t) => t !== 'transfer' && t !== 'loan_open').map(
  (value) => ({ value, label: TX_TYPE_LABELS[value] }),
)

function buildEqualShareMap(
  totalRaw: string,
  batchIds: readonly string[],
): Record<string, string> {
  if (batchIds.length < 2) return {}
  const totalPoisha = parseAmountPoisha(totalRaw)
  if (totalPoisha === null) {
    return Object.fromEntries(batchIds.map((id) => [id, '']))
  }
  try {
    const parts = splitEquallyPoisha(totalPoisha, batchIds.length)
    return Object.fromEntries(
      batchIds.map((id, i) => [id, poishaToString(parts[i])]),
    )
  } catch {
    return Object.fromEntries(batchIds.map((id) => [id, '']))
  }
}

export function EntryForm({ onSaved, editing }: EntryFormProps) {
  const old = editing?.[0]
  const oldIds = editing?.flatMap((r) => r.batch_id ?? []) ?? []
  const { farm } = useAuth()
  const assetCheckId = useId()
  const [account, setAccount] = useState<string>(old?.account && old.account !== 'cash' ? old.account : '')
  const [category, setCategory] = useState(old?.category ?? '')
  const [party, setParty] = useState(old?.party ?? '')
  const [parties, setParties] = useState<string[]>([])
  useEffect(() => {
    listTransactions()
      .then((rows) => setParties([...new Set(rows.flatMap((r) => r.party ?? []))]))
      .catch(() => {})
  }, [])
  const [date, setDate] = useState(() => old?.date ?? today())
  const [type, setType] = useState<TxType>(old?.type ?? 'expense')
  const [description, setDescription] = useState(old?.description ?? '')
  const [amount, setAmount] = useState(() => editing ? String(editing.reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100) : '')
  const [isAsset, setIsAsset] = useState(old?.is_asset ?? false)
  const [batches, setBatches] = useState<Batch[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>(oldIds)
  const [shares, setShares] = useState<Record<string, string>>(() => Object.fromEntries(editing?.flatMap((r) => r.batch_id ? [[r.batch_id, String(r.amount)]] : []) ?? []))
  const [customShares, setCustomShares] = useState(oldIds.length > 1)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    listBatches()
      .then((rows) => {
        if (active) setBatches(rows.filter((b) => b.status === 'active' || oldIds.includes(b.id)))
      })
      .catch(() => {
        // Optional field: keep list empty if local batch load fails
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleTypeChange(next: string) {
    setType(next as TxType)
    setIsAsset(false)
  }

  function handleAmountChange(next: string) {
    setAmount(next)
    if (selectedIds.length >= 2 && !customShares) {
      setShares(buildEqualShareMap(next, selectedIds))
    }
  }

  function handleToggleBatch(batchId: string) {
    const nextIds = selectedIds.includes(batchId)
      ? selectedIds.filter((id) => id !== batchId)
      : [...selectedIds, batchId]
    setSelectedIds(nextIds)
    setCustomShares(false)
    setShares(buildEqualShareMap(amount, nextIds))
    setError('')
  }

  function handleShareChange(batchId: string, nextValue: string) {
    setCustomShares(true)
    setShares((prev) => ({ ...prev, [batchId]: nextValue }))
    setError('')
  }

  function handleResetEqual() {
    setCustomShares(false)
    setShares(buildEqualShareMap(amount, selectedIds))
    setError('')
  }

  const isSplit = selectedIds.length >= 2
  const totalPoisha = parseAmountPoisha(amount)
  const sharePoishaList = isSplit
    ? selectedIds.map((id) => parseAmountPoisha(shares[id] ?? ''))
    : []
  const allSharesValid =
    isSplit && sharePoishaList.every((p) => p !== null && p > 0)
  const splitSumPoisha = isSplit
    ? sharePoishaList.reduce<number>((acc, p) => acc + (p ?? 0), 0)
    : 0
  const splitMatches =
    isSplit &&
    allSharesValid &&
    totalPoisha !== null &&
    splitSumPoisha === totalPoisha

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (!farm) {
      setError('Farm is not ready yet. Please try again.')
      return
    }
    try {
      addDays(date, 0)
    } catch {
      setError('Please enter a valid date.')
      return
    }
    const trimmedDesc = description.trim()
    if (!trimmedDesc) {
      setError('Description is required.')
      return
    }
    if (totalPoisha === null) {
      setError('Amount must be greater than 0 (max 2 decimals).')
      return
    }

    const totalAmount = poishaToAmount(totalPoisha)
    const assetFlag = type === 'expense' ? isAsset : false

    setBusy(true)
    setError('')
    try {
      if (isSplit) {
        const splitInputs = selectedIds.map((batchId) => {
          const raw = (shares[batchId] ?? '').trim()
          const parsed = Number(raw)
          if (!raw || !Number.isFinite(parsed) || parsed <= 0) {
            throw new Error('Each split share must be greater than 0.')
          }
          return { batch_id: batchId, amount: parsed }
        })
        await saveSplitTransaction({
          account: (account || null) as Account | null,
          category,
          party,
          farm_id: farm.id,
          date,
          type,
          description: trimmedDesc,
          amount: totalAmount,
          is_asset: assetFlag,
          splits: splitInputs,
        }, old?.id)
      } else {
        await saveTransaction({
          account: (account || null) as Account | null,
          category,
          party,
          farm_id: farm.id,
          date,
          type,
          description: trimmedDesc,
          amount: totalAmount,
          is_asset: assetFlag,
          batch_id: selectedIds[0] ?? null,
          loan_id: old?.loan_id,
        }, old?.id)
      }
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate>
      <Input label="Date" name="date" type="date" value={date} onChange={setDate} />
      <Select label="Type" options={TX_TYPE_OPTIONS} value={type} onChange={handleTypeChange} />
      <Pick label="Account" value={account} onChange={setAccount} all="Hand cash" options={ACCOUNTS.filter(([v]) => v !== 'cash')} />
      <Pick label="Category (optional)" value={category} onChange={setCategory} options={CATEGORIES.map((c) => [c, c])} all="None" />
      <label className="field">
        <span className="field-label">Party (optional)</span>
        <input className="field-control" list="parties" maxLength={80} value={party} onChange={(e) => setParty(e.target.value)} />
        <datalist id="parties">{parties.map((p) => <option key={p} value={p} />)}</datalist>
      </label>
      <Input
        label="Description"
        name="description"
        type="text"
        value={description}
        onChange={setDescription}
      />
      <Input
        label="Amount"
        name="amount"
        type="number"
        step="0.01"
        min="0.01"
        inputMode="decimal"
        value={amount}
        onChange={handleAmountChange}
      />
      {type === 'expense' && (
        <label className="field-check" htmlFor={assetCheckId}>
          <input
            id={assetCheckId}
            type="checkbox"
            checked={isAsset}
            onChange={(e) => setIsAsset(e.target.checked)}
          />
          <span>Asset (equipment or long-term item)</span>
        </label>
      )}
      <div className="field">
        <span className="field-label">Batch (optional — select 2+ to split)</span>
        {batches.length === 0 ? (
          <span className="tone-muted">No active batches.</span>
        ) : (
          <div className="stack">
            <BatchPicker
              batches={batches}
              selectedIds={selectedIds}
              onToggle={handleToggleBatch}
              renderAmount={(batch) =>
                isSplit ? (
                  <input
                    className="field-control"
                    type="number"
                    step="0.01"
                    min="0.01"
                    inputMode="decimal"
                    aria-label={`Amount for ${batch.name}`}
                    value={shares[batch.id] ?? ''}
                    onChange={(e) => handleShareChange(batch.id, e.target.value)}
                  />
                ) : null
              }
            />
            {isSplit && (
              <div className="split-summary">
                <span className={splitMatches ? 'tone-income' : 'tone-expense'}>
                  Split total: {fmtMoney2(splitSumPoisha / 100)}
                  {totalPoisha !== null ? ` / ${fmtMoney2(totalPoisha / 100)}` : ''}
                </span>
                <Button variant="secondary" onClick={handleResetEqual}>
                  Split equally
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      {error && (
        <p className="tone-expense" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary">
        {busy ? 'Saving...' : editing ? 'Save Changes' : isSplit ? 'Save Split Entry' : 'Save Entry'}
      </Button>
    </form>
  )
}
