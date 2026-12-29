import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { fmtDate, fmtMoney } from '../../lib/format.ts'
import { signedAmount } from '../../logic/cash.ts'
import type { Transaction } from '../../types.ts'
import { TX_TYPE_LABELS } from './txLabels.ts'

interface LedgerRowProps {
  tx: Transaction
  batchName?: string
  onReverse: (tx: Transaction) => void
  onEdit?: (tx: Transaction) => void
}

export function LedgerRow({ tx, batchName, onReverse, onEdit }: LedgerRowProps) {
  const isReversal = Boolean(tx.reverses_id)
  const isSplit = Boolean(tx.group_id)
  const signed = signedAmount(tx)
  const amountText = tx.type === 'transfer' ? fmtMoney(tx.amount) : signed >= 0 ? `+${fmtMoney(signed)}` : fmtMoney(signed)
  const amountTone = signed > 0 ? 'tone-income' : signed < 0 ? 'tone-expense' : 'tone-muted'
  const metaParts = [fmtDate(tx.date), TX_TYPE_LABELS[tx.type]]
  if (tx.is_asset) metaParts.push('Asset')
  if (isSplit) metaParts.push('Split')
  if (batchName) metaParts.push(batchName)
  if (isReversal) metaParts.push('Reversal')

  return (
    <Card title={tx.description}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="tone-muted">{metaParts.join(' · ')}</span>
        <strong className={amountTone}>{amountText}</strong>
      </div>
      {!isReversal && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {onEdit && <Button variant="secondary" onClick={() => onEdit(tx)}>Edit</Button>}
          <Button variant="secondary" onClick={() => onReverse(tx)}>
            Reverse
          </Button>
        </div>
      )}
    </Card>
  )
}
