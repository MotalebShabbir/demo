import type { TxType } from '../../types.ts'

export const TX_TYPE_LABELS: Record<TxType, string> = {
  opening: 'Opening',
  income: 'Income',
  loan_in: 'Loan in',
  loan_open: 'Existing loan',
  deposit: 'Deposit',
  saving_out: 'Saving withdrawal',
  transfer: 'Transfer',
  expense: 'Expense',
  saving: 'Saving',
  insurance: 'Insurance',
  installment: 'Installment',
  withdraw: 'Withdraw',
}
