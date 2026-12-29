import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ToastProvider } from '../../components/Toast.tsx'
import { toCsv } from '../../export/csv.ts'
import type { Transaction } from '../../types.ts'
import { buildLedgerCsvRows } from './ledgerCsv.ts'
import { LedgerPage } from './LedgerPage.tsx'

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    farm_id: 'f-1',
    date: '2026-12-27',
    description: 'Egg sale',
    type: 'income',
    amount: 805,
    is_asset: false,
    batch_id: null,
    reverses_id: null,
    group_id: null,
    updated_at: '2026-12-27T10:00:00.000Z',
    deleted: false,
    ...overrides,
  }
}

describe('buildLedgerCsvRows', () => {
  it('maps filtered rows with exact columns, plain signed numbers, Asset, and Batch name', () => {
    const batchNames = new Map([['b-1', 'Winter Chicken']])
    const rows = buildLedgerCsvRows(
      [
        makeTx({
          date: '2026-12-27',
          type: 'income',
          description: 'Chick sale',
          amount: 805,
          batch_id: 'b-1',
        }),
        makeTx({
          id: 'tx-2',
          date: '2026-12-28',
          type: 'expense',
          description: '=Incubator',
          amount: 3500,
          is_asset: true,
          batch_id: null,
        }),
        makeTx({
          id: 'tx-3',
          date: '2026-12-28',
          type: 'expense',
          description: 'Reversal: Feed',
          amount: 500,
          reverses_id: 'tx-9',
          group_id: null,
        }),
      ],
      batchNames,
    )

    expect(rows).toEqual([
      {
        Date: '2026-12-27',
        Type: 'Income',
        Description: 'Chick sale',
        Amount: 805,
        Asset: 'No',
        Batch: 'Winter Chicken',
        Category: '',
        Party: '',
      },
      {
        Date: '2026-12-28',
        Type: 'Expense',
        Description: '=Incubator',
        Amount: -3500,
        Asset: 'Yes',
        Batch: '',
        Category: '',
        Party: '',
      },
      {
        Date: '2026-12-28',
        Type: 'Expense',
        Description: 'Reversal: Feed',
        Amount: 500,
        Asset: 'No',
        Batch: '',
        Category: '',
        Party: '',
      },
    ])

    const csv = toCsv(rows)
    expect(csv).toBe(
      '\uFEFFDate,Type,Description,Amount,Asset,Batch,Category,Party\r\n' +
        '2026-12-27,Income,Chick sale,805,No,Winter Chicken,,\r\n' +
        "2026-12-28,Expense,'=Incubator,-3500,Yes,,,\r\n" +
        '2026-12-28,Expense,Reversal: Feed,500,No,,,',
    )
  })
})

describe('LedgerPage', () => {
  it('renders DateFilter, SummaryBox, + Entry, and CSV buttons', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <MemoryRouter><LedgerPage /></MemoryRouter>
      </ToastProvider>,
    )

    expect(html).toContain('This month')
    expect(html).toContain('This year')
    expect(html).toContain('Custom')
    expect(html).toContain('Cash')
    expect(html).toContain('Income')
    expect(html).toContain('Expense')
    expect(html).toContain('Asset')
    expect(html).toContain('+ Entry')
    expect(html).toContain('CSV')
    expect(html).toContain('Loading ledger...')
  })
})
