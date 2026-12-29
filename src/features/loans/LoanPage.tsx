import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Input } from '../../components/Input.tsx'
import { Modal } from '../../components/Modal.tsx'
import { Select } from '../../components/Select.tsx'
import { useToast } from '../../components/Toast.tsx'
import { listTransactions, saveTransaction } from '../../data/transactionRepo.ts'
import { today } from '../../lib/dates.ts'
import { fmtDate, fmtMoney2 } from '../../lib/format.ts'
import { ACCOUNTS } from '../../logic/accounts.ts'
import { canEdit } from '../../logic/edit.ts'
import { frequencyLabel, loanStates, type LoanState } from '../../logic/loans.ts'
import { subscribeSync } from '../../sync/sync.ts'
import type { Account, Transaction } from '../../types.ts'

const accountOptions = ACCOUNTS.map(([value, label]) => ({ value, label }))

export function LoanPage() {
  const [loans, setLoans] = useState<LoanState[]>([])
  const [rows, setRows] = useState<Transaction[]>([])
  const [editing, setEditing] = useState<LoanState | null>(null)
  const [adding, setAdding] = useState(false)
  const [paying, setPaying] = useState<LoanState | null>(null)
  const load = useCallback(() => {
    void listTransactions().then((all) => { setRows(all); setLoans(loanStates(all)) })
  }, [])
  useEffect(() => {
    load()
    return subscribeSync(load)
  }, [load])
  const done = () => { setAdding(false); setPaying(null); setEditing(null); load() }

  return (
    <div className="stack">
      <Button onClick={() => setAdding(true)}>+ Loan</Button>
      {loans.length === 0 && <p className="tone-muted">No loans yet. Add one to see due dates.</p>}
      {loans.map((l) => (
        <Card key={l.row.id} title={l.row.party ?? 'Loan'}>
          <p>Left to pay: <strong>{fmtMoney2(l.left)}</strong></p>
          <p className="tone-muted">{frequencyLabel(l.terms)} · Paid {l.paid} of {l.terms.count} installments</p>
          {l.paid === l.terms.paid && canEdit(l.row, rows) && <Button variant="secondary" onClick={() => setEditing(l)}>Edit loan</Button>}
          {l.due ? (
            <>
              <p className={l.due < today() ? 'tone-expense' : undefined}>
                {l.due < today() ? 'Overdue since' : 'Next due'} {fmtDate(l.due)}: {fmtMoney2(l.nextPrincipal + l.nextCharge)}
              </p>
              <Button variant="secondary" onClick={() => setPaying(l)}>Pay installment</Button>
            </>
          ) : <p className="tone-income">Fully paid</p>}
        </Card>
      ))}
      {adding && <Modal title="New loan" onClose={() => setAdding(false)}><LoanForm onSaved={done} /></Modal>}
      {editing && <Modal title="Edit loan" onClose={() => setEditing(null)}><LoanForm editing={editing} onSaved={done} /></Modal>}
      {paying && <Modal title="Pay installment" onClose={() => setPaying(null)}><PayForm loan={paying} onSaved={done} /></Modal>}
    </div>
  )
}

function LoanForm({ onSaved, editing }: { onSaved: () => void; editing?: LoanState }) {
  const { farm } = useAuth()
  const toast = useToast()
  const [v, setV] = useState(() => {
    if (!editing) return { lender: '', date: today(), amount: '', total: '', count: '', every: 'week', months: '3', first: today(), paid: '0', kind: 'loan_in', account: 'cash' }
    const { row, terms: t } = editing, step = t.step ?? 1
    return {
      lender: row.party ?? '', date: row.date, amount: String(row.amount), total: String(t.total), count: String(t.count),
      every: t.every === 'week' ? 'week' : step === 1 ? 'month' : step === 12 ? 'year' : 'months',
      months: String(step), first: t.first, paid: String(t.paid), kind: row.type as string, account: (row.account ?? 'cash') as string,
    }
  })
  const set = (k: keyof typeof v) => (x: string) => setV((old) => ({ ...old, [k]: x }))

  async function save() {
    const amount = Number(v.amount), total = Number(v.total), count = Number(v.count), paid = Number(v.paid)
    const step = v.every === 'year' ? 12 : v.every === 'months' ? Number(v.months) : 1
    try {
      if (!farm || !v.lender.trim()) throw new Error('Lender is required')
      if (!(total >= amount)) throw new Error('Total repayment cannot be less than the loan')
      if (!Number.isInteger(count) || count < 1 || count > 520) throw new Error('Installments must be 1 to 520')
      if (!Number.isInteger(paid) || paid < 0 || paid >= count) throw new Error('Already paid must be less than installments')
      if (!Number.isInteger(step) || step < 1 || step > 120) throw new Error('Months must be 1 to 120')
      if (!v.first) throw new Error('First due date is required')
      await saveTransaction({
        farm_id: farm.id, date: v.date, description: `Loan: ${v.lender.trim()}`,
        type: v.kind as 'loan_in' | 'loan_open', amount, party: v.lender, account: v.account as Account,
        loan: { total, count, paid, first: v.first, every: v.every === 'week' ? 'week' : 'month', step },
      }, editing?.row.id)
      onSaved()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <div className="stack">
      <Input label="Lender" name="lender" type="text" value={v.lender} onChange={set('lender')} />
      <Input label="Loan date" name="date" type="date" value={v.date} onChange={set('date')} />
      <Input label="Loan amount" name="amount" type="number" value={v.amount} onChange={set('amount')} />
      <Input label="Total to repay" name="total" type="number" value={v.total} onChange={set('total')} />
      <Input label="Number of installments" name="count" type="number" value={v.count} onChange={set('count')} />
      <Select label="Every" value={v.every} onChange={set('every')} options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'months', label: 'Several months' }, { value: 'year', label: 'Year' }]} />
      {v.every === 'months' && <Input label="How many months apart" name="months" type="number" value={v.months} onChange={set('months')} />}
      <Input label="First due date" name="first" type="date" value={v.first} onChange={set('first')} />
      <Input label="Installments already paid" name="paid" type="number" value={v.paid} onChange={set('paid')} />
      <Select label="The money" value={v.kind} onChange={set('kind')} options={[{ value: 'loan_in', label: 'Add to balance now' }, { value: 'loan_open', label: 'Already counted (old loan)' }]} />
      {v.kind === 'loan_in' && <Select label="Account" value={v.account} onChange={set('account')} options={accountOptions} />}
      <Button onClick={() => void save()}>Save loan</Button>
    </div>
  )
}

function PayForm({ loan, onSaved }: { loan: LoanState; onSaved: () => void }) {
  const toast = useToast()
  const [date, setDate] = useState(today())
  const [principal, setPrincipal] = useState(String(loan.nextPrincipal))
  const [charge, setCharge] = useState(String(loan.nextCharge))
  const [account, setAccount] = useState('cash')
  const [busy, setBusy] = useState(false)

  async function save() {
    const a = Number(principal), c = Number(charge)
    const base = { farm_id: loan.row.farm_id, date, loan_id: loan.row.id, party: loan.row.party, account: account as Account }
    try {
      const valid = (n: number) => n >= 0 && Number(n.toFixed(2)) === n
      if (!valid(a) || !valid(c) || a + c === 0) throw new Error('Enter valid amounts')
      setBusy(true)
      if (a > 0) await saveTransaction({ ...base, type: 'installment', amount: a, description: `Installment: ${loan.row.party}` })
      if (c > 0) await saveTransaction({ ...base, type: 'expense', amount: c, category: 'Charges', description: `Loan charge: ${loan.row.party}` })
      onSaved()
    } catch (e) {
      setBusy(false)
      toast((e as Error).message)
    }
  }

  return (
    <div className="stack">
      <Input label="Payment date" name="date" type="date" value={date} onChange={setDate} />
      <Input label="Principal" name="principal" type="number" value={principal} onChange={setPrincipal} />
      <Input label="Service charge" name="charge" type="number" value={charge} onChange={setCharge} />
      <Select label="Paid from" value={account} onChange={setAccount} options={accountOptions} />
      <Button disabled={busy} onClick={() => void save()}>Save payment</Button>
    </div>
  )
}
