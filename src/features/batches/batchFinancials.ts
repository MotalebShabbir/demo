import type { SummaryItem } from '../../components/SummaryBox.tsx'
import { fmtMoney } from '../../lib/format.ts'
import { totals } from '../../logic/cash.ts'
import type { Transaction } from '../../types.ts'

export interface BatchFinancials {
  income: number
  expense: number
  profit: number
}

export function batchFinancials(
  txns: readonly Transaction[],
  batchId: string,
): BatchFinancials {
  const matching = txns.filter((row) => !row.deleted && row.batch_id === batchId)
  const { income, expense } = totals(matching)
  const incomePoisha = Math.round(income * 100)
  const expensePoisha = Math.round(expense * 100)
  const profitPoisha = incomePoisha - expensePoisha

  return {
    income: incomePoisha === 0 ? 0 : incomePoisha / 100,
    expense: expensePoisha === 0 ? 0 : expensePoisha / 100,
    profit: profitPoisha === 0 ? 0 : profitPoisha / 100,
  }
}

export function batchFinancialItems(summary: BatchFinancials): SummaryItem[] {
  const profitTone =
    summary.profit < 0 ? 'expense' : summary.profit > 0 ? 'income' : undefined

  return [
    { label: 'Income', value: fmtMoney(summary.income), tone: 'income' },
    { label: 'Expense', value: fmtMoney(summary.expense), tone: 'expense' },
    { label: 'Profit', value: fmtMoney(summary.profit), tone: profitTone },
  ]
}
