import { addDays } from '../lib/dates.ts'
import type { LoanTerms, Transaction } from '../types.ts'

const p = (n: number) => Math.round(n * 100)
const pad = (n: number) => String(n).padStart(2, '0')

export function dueDate(t: LoanTerms, i: number): string {
  if (t.every === 'week') return addDays(t.first, 7 * i)
  const [y, m, d] = t.first.split('-').map(Number)
  const last = new Date(y, m + i * (t.step ?? 1), 0)
  return `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(Math.min(d, last.getDate()))}`
}

// Equal shares in poisha; the last one takes the remainder.
function share(total: number, count: number, i: number) {
  const base = Math.floor(total / count)
  return i === count - 1 ? total - base * (count - 1) : base
}

export function frequencyLabel({ every, step = 1 }: LoanTerms): string {
  if (every === 'week') return 'Weekly'
  if (step === 1) return 'Monthly'
  return step === 12 ? 'Yearly' : `Every ${step} months`
}

export function loanStates(rows: readonly Transaction[]) {
  const reversed = new Set(rows.map((r) => r.reverses_id))
  const live = rows.filter((r) => !r.deleted && !r.reverses_id && !reversed.has(r.id))
  return live.flatMap((row) => {
    const t = row.loan
    if (!t) return []
    if (row.type !== 'loan_in' && row.type !== 'loan_open') return []
    const pays = live.filter((r) => r.loan_id === row.id)
    const principal = p(row.amount)
    const charge = p(t.total) - principal
    const paid = t.paid + pays.filter((r) => r.type === 'installment').length
    const left = (total: number, type: string) => {
      let done = 0
      for (let i = 0; i < t.paid; i++) done += share(total, t.count, i)
      for (const r of pays) if (r.type === type) done += p(r.amount)
      return Math.max(0, total - done)
    }
    const pLeft = left(principal, 'installment')
    const cLeft = left(charge, 'expense')
    const i = Math.min(paid, t.count - 1)
    const next = (total: number, rest: number) =>
      (paid >= t.count - 1 ? rest : Math.min(share(total, t.count, i), rest)) / 100
    const done = pLeft + cLeft === 0
    return [{
      row, terms: t, paid, done,
      left: (pLeft + cLeft) / 100,
      due: done ? null : dueDate(t, i),
      nextPrincipal: next(principal, pLeft),
      nextCharge: next(charge, cLeft),
    }]
  })
}
export type LoanState = ReturnType<typeof loanStates>[number]
