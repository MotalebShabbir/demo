import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/Toast.tsx'
import type { SyncErrorEntry } from '../../sync/push.ts'
import type {
  Batch,
  Brooder,
  MeterReading,
  PowerSettings,
  Transaction,
} from '../../types.ts'

let mockLastSyncError: string | null = null
let mockPendingCount = 0

vi.mock('../../auth/AuthProvider.tsx', () => ({
  useAuth: () => ({
    user: { id: 'u-1', email: 'farmer@example.com' },
    farm: { id: 'f-1', owner_id: 'u-1', name: 'My Farm' },
    loading: false,
  }),
}))

vi.mock('../../sync/useSync.ts', () => ({
  useSync: () => ({
    status: mockPendingCount > 0 ? 'pending' : 'synced',
    pendingCount: mockPendingCount,
    syncNow: vi.fn(),
  }),
}))

vi.mock('../../sync/sync.ts', () => ({
  getLastSyncError: () => mockLastSyncError,
  getSyncErrors: vi.fn(async () => []),
  subscribeSync: vi.fn(() => () => {}),
  waitForSync: vi.fn(async () => {}),
  clearLastSyncError: vi.fn(),
}))

const { RejectedEntriesCard } = await import('./RejectedEntriesCard.tsx')
const { SettingsPage } = await import('./SettingsPage.tsx')

const TX: Transaction = {
  id: 'tx-1',
  farm_id: 'f-1',
  date: '2026-12-27',
  description: 'Chicken feed',
  type: 'expense',
  amount: 12500,
  is_asset: false,
  batch_id: null,
  reverses_id: null,
  group_id: null,
  updated_at: '2026-12-27T10:00:00.000Z',
  deleted: false,
}

const BATCH: Batch = {
  id: 'b-1',
  farm_id: 'f-1',
  name: 'Winter Quail',
  species: 'quail',
  egg_count: 100,
  set_date: '2026-12-08',
  hatched_count: null,
  status: 'active',
  updated_at: '2026-12-08T00:00:00.000Z',
  deleted: false,
}

describe('SettingsPage', () => {
  beforeEach(() => {
    mockLastSyncError = null
    mockPendingCount = 0
  })

  it('renders account email, Sync now, pending count, last sync error, and Logout', () => {
    mockPendingCount = 1234
    mockLastSyncError = 'Network timeout'

    const html = renderToStaticMarkup(
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>,
    )

    expect(html).toContain('farmer@example.com')
    expect(html).toContain('Sync now')
    expect(html).toContain('Pending entries')
    expect(html).toContain('1,234')
    expect(html).toContain('Last sync error')
    expect(html).toContain('Network timeout')
    expect(html).toContain('Export backup')
    expect(html).toContain('Restore backup')
    expect(html).toContain('Logout')
  })

  it('shows None when there is no last sync error', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>,
    )

    expect(html).toContain('None')
  })
})

describe('RejectedEntriesCard', () => {
  it('renders nothing when there are no rejected entries', () => {
    expect(renderToStaticMarkup(<RejectedEntriesCard entries={[]} />)).toBe('')
  })

  it('renders rejected transaction details, rejected batch name, reasons, and newest first', () => {
    const entries: SyncErrorEntry[] = [
      {
        seq: 1,
        table: 'batches',
        id: 'b-1',
        code: '22P02',
        message: 'invalid uuid',
        at: '2026-12-27T09:00:00.000Z',
        row: BATCH,
      },
      {
        seq: 2,
        table: 'transactions',
        id: 'tx-1',
        code: 'P0001',
        message: 'cannot reverse a reversal transaction',
        at: '2026-12-27T10:00:00.000Z',
        row: TX,
      },
    ]

    const html = renderToStaticMarkup(<RejectedEntriesCard entries={entries} />)

    expect(html).toContain('Rejected entries (2)')
    expect(html).toContain('27 December 2026')
    expect(html).toContain('Chicken feed')
    expect(html).toContain('৳12,500')
    expect(html).toContain('cannot reverse a reversal transaction (P0001)')
    expect(html).toContain('Winter Quail')
    expect(html).toContain('invalid uuid (22P02)')
    // Newest entry (transaction seq 2) appears before older entry (batch seq 1)
    expect(html.indexOf('Chicken feed')).toBeLessThan(html.indexOf('Winter Quail'))
  })

  it('handles legacy rejected entries missing row safely', () => {
    const legacy = {
      seq: 3,
      table: 'transactions',
      id: 'legacy-tx-9',
      code: '23505',
      message: 'duplicate reversal',
      at: '2026-12-27T08:00:00.000Z',
    } as SyncErrorEntry

    const html = renderToStaticMarkup(<RejectedEntriesCard entries={[legacy]} />)
    expect(html).toContain('legacy-tx-9')
    expect(html).toContain('duplicate reversal (23505)')
  })

  it('renders rejected brooder, meter reading, and power settings with details and reasons', () => {
    const brooder: Brooder = {
      id: 'br-1',
      farm_id: 'f-1',
      name: 'Brooder A',
      batch_id: 'other-farm',
      batch_name: 'Winter Quail',
      watts: 200,
      hours: 24,
      chicks: 50,
      updated_at: '2026-12-28T08:00:00.000Z',
      deleted: false,
    }
    const reading: MeterReading = {
      id: 'mr-1',
      farm_id: 'f-1',
      at: '2026-12-28T09:15',
      kwh: 123.45,
      rate: 8.93,
      rate_mode: 'fixed',
      mode: 'shared',
      snapshot: [],
      updated_at: '2026-12-28T09:15:00.000Z',
      deleted: false,
    }
    const settings: PowerSettings = {
      id: 'f-1',
      farm_id: 'f-1',
      rate: 8.93,
      meter_mode: 'farm',
      rate_mode: 'fixed',
      updated_at: '2026-12-28T09:30:00.000Z',
      deleted: false,
    }

    const entries: SyncErrorEntry[] = [
      {
        seq: 1,
        table: 'brooders',
        id: 'br-1',
        code: 'P0001',
        message: 'batch_id must belong to the same farm',
        at: '2026-12-28T08:00:00.000Z',
        row: brooder,
      },
      {
        seq: 2,
        table: 'meter_readings',
        id: 'mr-1',
        code: '23514',
        message: 'kwh must be >= 0',
        at: '2026-12-28T09:15:00.000Z',
        row: reading,
      },
      {
        seq: 3,
        table: 'power_settings',
        id: 'f-1',
        code: '23514',
        message: 'rate must be > 0',
        at: '2026-12-28T09:30:00.000Z',
        row: settings,
      },
    ]

    const html = renderToStaticMarkup(<RejectedEntriesCard entries={entries} />)
    expect(html).toContain('Rejected entries (3)')
    expect(html).toContain('Brooder A')
    expect(html).toContain('Winter Quail')
    expect(html).toContain('batch_id must belong to the same farm (P0001)')
    expect(html).toContain('28 December 2026 09:15')
    expect(html).toContain('123.45 kWh')
    expect(html).toContain('kwh must be &gt;= 0 (23514)')
    expect(html).toContain('Power settings')
    expect(html).toContain('৳8.93/kWh')
    expect(html).toContain('Farm only')
    expect(html).toContain('rate must be &gt; 0 (23514)')
  })

  it('handles legacy power rejected entries missing row safely', () => {
    const entries = [
      {
        seq: 1,
        table: 'brooders',
        id: 'legacy-br-1',
        code: 'P0001',
        message: 'bad batch',
        at: '2026-12-28T08:00:00.000Z',
      },
      {
        seq: 2,
        table: 'meter_readings',
        id: 'legacy-mr-2',
        code: '22P02',
        message: 'bad timestamp',
        at: '2026-12-28T08:01:00.000Z',
      },
      {
        seq: 3,
        table: 'power_settings',
        id: 'legacy-ps-3',
        code: '23514',
        message: 'bad rate',
        at: '2026-12-28T08:02:00.000Z',
      },
    ] as SyncErrorEntry[]

    const html = renderToStaticMarkup(<RejectedEntriesCard entries={entries} />)
    expect(html).toContain('legacy-br-1')
    expect(html).toContain('legacy-mr-2')
    expect(html).toContain('legacy-ps-3')
  })
})
