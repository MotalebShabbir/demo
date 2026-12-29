import { useEffect, useState } from 'react'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Input } from '../../components/Input.tsx'
import { SummaryBox } from '../../components/SummaryBox.tsx'
import { listBatches } from '../../data/batchRepo.ts'
import { listTransactions } from '../../data/transactionRepo.ts'
import { downloadCsv } from '../../export/csv.ts'
import { today } from '../../lib/dates.ts'
import { fmtDate, fmtMoney2 } from '../../lib/format.ts'
import { totals } from '../../logic/cash.ts'
import { subscribeSync } from '../../sync/sync.ts'
import type { Batch, Transaction } from '../../types.ts'
import { monthRange, yearRange } from '../ledger/dateRange.ts'
import { buildLedgerCsvRows } from '../ledger/ledgerCsv.ts'
import { TX_TYPE_LABELS } from '../ledger/txLabels.ts'
import { CATEGORIES } from './categories.ts'
import { Pick } from './Pick.tsx'
import { filterTx, groupBy, sums, withoutReversed } from './report.ts'
import type { Filter } from './report.ts'

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="data-table-wrap">
      <table className="data-table">
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

export function ReportsPage() {
  const [all, setAll] = useState<Transaction[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [range, setRange] = useState(() => monthRange(today()))
  const [f, setF] = useState<Filter>({})
  const [group, setGroup] = useState('type')
  const [hide, setHide] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const load = () =>
      Promise.all([listTransactions(), listBatches()])
        .then(([t, b]) => { setAll(t); setBatches(b) })
        .catch(() => setError('Failed to load report data.'))
    void load()
    return subscribeSync(() => void load())
  }, [])

  const set = (key: keyof Filter) => (value: string) => setF((old) => ({ ...old, [key]: value }))
  const names = new Map(batches.map((b) => [b.id, b.name]))
  const { from, to } = range
  const base = hide ? withoutReversed(all) : all
  const rows = filterTx(base.filter((t) => (!from || t.date >= from) && (!to || t.date <= to)), f)
  const s = sums(rows)
  const keys: Record<string, (t: Transaction) => string> = {
    type: (t) => TX_TYPE_LABELS[t.type],
    batch: (t) => names.get(t.batch_id ?? '') ?? 'No batch',
    category: (t) => t.category ?? 'No category',
    party: (t) => t.party ?? 'No party',
    month: (t) => t.date.slice(0, 7),
  }
  const byBatch = batches
    .filter((b) => !f.batch || b.id === f.batch)
    .map((b) => ({ b, s: sums(rows.filter((t) => t.batch_id === b.id)) }))
    .filter((x) => x.s.count > 0 || f.batch)
  const year = yearRange(today())
  const last = new Date(Number(today().slice(0, 4)), Number(today().slice(5, 7)) - 2, 1)
  const lastMonth = monthRange(`${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-01`)

  return (
    <div className="stack">
      <Card title="Filters">
        <div className="stack no-print">
          <div className="row">
            <Button variant="secondary" onClick={() => setRange(monthRange(today()))}>This month</Button>
            <Button variant="secondary" onClick={() => setRange(lastMonth)}>Last month</Button>
            <Button variant="secondary" onClick={() => setRange(year)}>This year</Button>
            <Button variant="secondary" onClick={() => setRange({ from: '', to: '' })}>All time</Button>
          </div>
          <div className="form-grid-2">
            <Input label="From" name="from" type="date" value={from} onChange={(v) => setRange({ from: v, to })} />
            <Input label="To" name="to" type="date" value={to} onChange={(v) => setRange({ from, to: v })} />
            <Pick label="Batch" value={f.batch ?? ''} onChange={set('batch')} options={[['none', 'No batch'], ...batches.map((b) => [b.id, b.name])]} />
            <Pick label="Type" value={f.type ?? ''} onChange={set('type')} options={Object.entries(TX_TYPE_LABELS)} />
            <Pick label="Category" value={f.category ?? ''} onChange={set('category')} options={CATEGORIES.map((c) => [c, c])} />
            <Pick label="Party" value={f.party ?? ''} onChange={set('party')} options={[...new Set(all.flatMap((t) => t.party ?? []))].map((p) => [p, p])} />
            <Pick label="Cash flow" value={f.flow ?? ''} onChange={set('flow')} options={[['in', 'In'], ['out', 'Out']]} />
            <Pick label="Asset" value={f.asset ?? ''} onChange={set('asset')} options={[['yes', 'Asset only'], ['no', 'Not asset']]} />
            <Input label="Min amount" name="min" type="number" value={f.min ?? ''} onChange={set('min')} />
            <Input label="Max amount" name="max" type="number" value={f.max ?? ''} onChange={set('max')} />
            <Input label="Search" name="query" type="search" value={f.query ?? ''} onChange={set('query')} />
            <Pick label="Group by" value={group} onChange={setGroup} all="No grouping" options={[['type', 'Type'], ['batch', 'Batch'], ['category', 'Category'], ['party', 'Party'], ['month', 'Month']]} />
          </div>
          <label className="row"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Hide reversed entries</label>
          <div className="row">
            <Button variant="secondary" onClick={() => setF({})}>Clear filters</Button>
            <Button onClick={() => downloadCsv(`report-${from || 'start'}-${to || today()}.csv`, buildLedgerCsvRows(rows, names))}>CSV</Button>
            <Button onClick={() => window.print()}>Print / PDF</Button>
          </div>
        </div>
      </Card>
      {error && <p className="tone-expense" role="alert">{error}</p>}
      <p>{from ? fmtDate(from) : 'Start'} – {to ? fmtDate(to) : 'Now'} · {s.count} entries</p>
      <SummaryBox items={[
        { label: 'Opening cash', value: fmtMoney2(from ? totals(all.filter((t) => t.date < from)).cash : 0) },
        { label: 'Closing cash', value: fmtMoney2(totals(all.filter((t) => !to || t.date <= to)).cash) },
        { label: 'In', value: fmtMoney2(s.in) },
        { label: 'Out', value: fmtMoney2(s.out) },
        { label: 'Income', value: fmtMoney2(s.income), tone: 'income' },
        { label: 'Expense', value: fmtMoney2(s.expense), tone: 'expense' },
        { label: 'Profit', value: fmtMoney2(s.profit), tone: s.profit < 0 ? 'expense' : 'income' },
      ]} />
      {group && (
        <Card title="Summary">
          <Table head={['Group', 'Count', 'In', 'Out']} rows={groupBy(rows, keys[group]).map((g) => [g.name, g.count, fmtMoney2(g.in), fmtMoney2(g.out)])} />
        </Card>
      )}
      {byBatch.length > 0 && (
        <Card title="Batches">
          <Table head={['Batch', 'Eggs', 'Hatched', 'Rate', 'Infertile', 'Died', 'Income', 'Expense', 'Profit']} rows={byBatch.map(({ b, s }) => [b.name, b.egg_count, b.hatched_count ?? '-', b.hatched_count === null ? '-' : `${Math.round((b.hatched_count * 1000) / b.egg_count) / 10}%`, b.infertile_count ?? '-', (b.deaths ?? []).reduce((n, d) => n + d.count, 0), fmtMoney2(s.income), fmtMoney2(s.expense), fmtMoney2(s.profit)])} />
        </Card>
      )}
      <Card title="Entries">
        <Table head={['Date', 'Type', 'Description', 'Batch', 'Party', 'Amount']} rows={rows.map((t) => [fmtDate(t.date), TX_TYPE_LABELS[t.type], t.description, names.get(t.batch_id ?? '') ?? '-', t.party ?? '-', fmtMoney2(t.amount)])} />
      </Card>
    </div>
  )
}
