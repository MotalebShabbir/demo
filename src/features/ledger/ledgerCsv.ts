import type { CsvRow } from '../../export/csv.ts'
import { signedAmount } from '../../logic/cash.ts'
import type { Transaction } from '../../types.ts'
import { TX_TYPE_LABELS } from './txLabels.ts'

export function buildLedgerCsvRows(
  txns: readonly Transaction[],
  batchNames: ReadonlyMap<string, string>,
): CsvRow[] {
  return txns.map((tx) => ({
    Date: tx.date,
    Type: TX_TYPE_LABELS[tx.type],
    Description: tx.description,
    Amount: signedAmount(tx),
    Asset: tx.is_asset ? 'Yes' : 'No',
    Batch: tx.batch_id ? (batchNames.get(tx.batch_id) ?? '') : '',
    Category: tx.category ?? '',
    Party: tx.party ?? '',
  }))
}
