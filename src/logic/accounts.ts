import type { Account, Transaction } from '../types.ts'
import { signedAmount } from './cash.ts'

export const ACCOUNTS: [Account, string][] = [['cash', 'Hand cash'], ['bank', 'Bank'], ['bkash', 'bKash'], ['nagad', 'Nagad']]

export function balances(rows: readonly Transaction[]): Record<Account, number> {
  const p = { cash: 0, bank: 0, bkash: 0, nagad: 0 }
  for (const t of rows) {
    if (t.deleted) continue
    if (t.type === 'transfer') {
      const v = Math.round(t.amount * 100) * (t.reverses_id ? -1 : 1)
      p[t.account ?? 'cash'] -= v
      p[t.to_account ?? 'cash'] += v
    } else p[t.account ?? 'cash'] += Math.round(signedAmount(t) * 100)
  }
  return { cash: p.cash / 100, bank: p.bank / 100, bkash: p.bkash / 100, nagad: p.nagad / 100 }
}

export function feeFor(amount: number, perThousand: number): number {
  return Math.round((amount * perThousand) / 10) / 100
}
