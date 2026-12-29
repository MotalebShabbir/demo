import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Input } from '../../components/Input.tsx'
import { Modal } from '../../components/Modal.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { listTransactions, saveTransaction } from '../../data/transactionRepo.ts'
import { today } from '../../lib/dates.ts'
import { fmtMoney2 } from '../../lib/format.ts'
import { ACCOUNTS, balances, feeFor } from '../../logic/accounts.ts'
import { subscribeSync } from '../../sync/sync.ts'
import type { Account } from '../../types.ts'
import { Pick } from '../reports/Pick.tsx'

function readRate(account: string): string {
  try { return localStorage.getItem(`fee:${account}`) ?? '' } catch { return '' }
}

function TransferForm({ onSaved }: { onSaved: () => void }) {
  const { farm } = useAuth()
  const [date, setDate] = useState(today())
  const [from, setFrom] = useState<Account>('bkash')
  const [to, setTo] = useState<Account>('cash')
  const [amount, setAmount] = useState('')
  const [rate, setRate] = useState(() => readRate('bkash'))
  const [custom, setCustom] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fee = custom ?? String(feeFor(Number(amount) || 0, Number(rate) || 0))
  const name = (a: Account) => ACCOUNTS.find(([v]) => v === a)![1]

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!farm || busy) return
    if (!/^\d+(\.\d{1,2})?$/.test(fee)) return setError('Fee must be 0 or more, up to 2 decimals')
    setBusy(true)
    try {
      const base = { farm_id: farm.id, date, is_asset: false, batch_id: null, account: from }
      await saveTransaction({ ...base, type: 'transfer', to_account: to, amount: Number(amount), description: `Transfer: ${name(from)} to ${name(to)}` })
      try { localStorage.setItem(`fee:${from}`, rate) } catch { /* rate is only a convenience */ }
      if (Number(fee) > 0) {
        await saveTransaction({ ...base, type: 'expense', category: 'Charges', amount: Number(fee), description: `Charge: ${name(from)} to ${name(to)}` })
      }
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transfer')
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <Input label="Date" name="date" type="date" value={date} onChange={setDate} />
      <Pick label="From" all="Choose" value={from} options={ACCOUNTS} onChange={(v) => { setFrom((v || 'cash') as Account); setRate(readRate(v)); setCustom(null) }} />
      <Pick label="To" all="Choose" value={to} options={ACCOUNTS} onChange={(v) => setTo((v || 'cash') as Account)} />
      <Input label="Amount" name="amount" type="number" value={amount} onChange={(v) => { setAmount(v); setCustom(null) }} />
      <Input label="Fee per 1000" name="rate" type="number" value={rate} onChange={(v) => { setRate(v); setCustom(null) }} />
      <Input label="Fee (change if different)" name="fee" type="number" value={fee} onChange={setCustom} />
      {error && <p className="tone-expense" role="alert">{error}</p>}
      <Button type="submit">{busy ? 'Saving...' : 'Move money'}</Button>
    </form>
  )
}

export function AccountsCard({ changed, onSaved }: { changed: unknown; onSaved: () => void }) {
  const [sum, setSum] = useState(() => balances([]))
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const load = () => listTransactions(undefined, today()).then((rows) => setSum(balances(rows))).catch(() => {})
    void load()
    return subscribeSync(() => void load())
  }, [changed])

  return (
    <Card title="Accounts (today)">
      <SummaryBox items={ACCOUNTS.map(([key, label]) => ({ label, value: fmtMoney2(sum[key]), tone: sum[key] < 0 ? 'expense' as const : undefined }))} />
      <Button variant="secondary" onClick={() => setOpen(true)}>Move money</Button>
      {open && (
        <Modal title="Move money" onClose={() => setOpen(false)}>
          <TransferForm onSaved={() => { setOpen(false); onSaved() }} />
        </Modal>
      )}
    </Card>
  )
}
