import { signedAmount, totals } from '../../logic/cash.ts'
import type { Transaction } from '../../types.ts'

export interface Filter {
  type?: string
  batch?: string // batch id, or 'none'
  category?: string
  party?: string
  query?: string
  min?: string
  max?: string
  flow?: string // 'in' | 'out'
  asset?: string // 'yes' | 'no'
}

export function filterTx(rows: readonly Transaction[], f: Filter): Transaction[] {
  const q = f.query?.trim().toLowerCase()
  return rows.filter((t) =>
    (!f.type || t.type === f.type) &&
    (!f.batch || (f.batch === 'none' ? !t.batch_id : t.batch_id === f.batch)) &&
    (!f.category || t.category === f.category) &&
    (!f.party || t.party === f.party) &&
    (!q || `${t.description} ${t.party ?? ''} ${t.category ?? ''}`.toLowerCase().includes(q)) &&
    (!f.min || t.amount >= Number(f.min)) &&
    (!f.max || t.amount <= Number(f.max)) &&
    (!f.flow || (f.flow === 'in' ? signedAmount(t) > 0 : signedAmount(t) < 0)) &&
    (!f.asset || t.is_asset === (f.asset === 'yes')))
}

/** Drops each reversed entry together with its reversal. */
export function withoutReversed(rows: readonly Transaction[]): Transaction[] {
  const reversed = new Set(rows.map((t) => t.reverses_id))
  return rows.filter((t) => !t.reverses_id && !reversed.has(t.id))
}

export function sums(rows: readonly Transaction[]) {
  let inP = 0
  let outP = 0
  for (const t of rows) {
    const p = Math.round(signedAmount(t) * 100)
    if (p > 0) inP += p
    else outP -= p
  }
  const { income, expense } = totals(rows)
  return {
    count: rows.length,
    in: inP / 100,
    out: outP / 100,
    income,
    expense,
    profit: (Math.round(income * 100) - Math.round(expense * 100)) / 100,
  }
}

export function groupBy(rows: readonly Transaction[], key: (t: Transaction) => string) {
  const map = new Map<string, Transaction[]>()
  for (const t of rows) {
    const k = key(t)
    map.set(k, [...(map.get(k) ?? []), t])
  }
  return [...map].map(([name, list]) => ({ name, ...sums(list) })).sort((a, b) => a.name.localeCompare(b.name))
}
