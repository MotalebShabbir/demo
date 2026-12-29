import { beforeEach, describe, expect, it, vi } from 'vitest'

const order: string[] = []
let resolveSync!: () => void

const mockWaitForSync = vi.fn(
  () =>
    new Promise<void>((resolve) => {
      order.push('waitForSync:start')
      resolveSync = () => {
        order.push('waitForSync:end')
        resolve()
      }
    }),
)
const mockSignOut = vi.fn(async () => {
  order.push('signOut')
})
const mockClearAll = vi.fn(async () => {
  order.push('clearAll')
})
const mockClearLastSyncError = vi.fn(() => {
  order.push('clearLastSyncError')
})

const mockPending = vi.fn(async (): Promise<unknown[]> => [])
const mockGetSyncErrors = vi.fn(async (): Promise<unknown[]> => [])

vi.mock('../../sync/sync.ts', () => ({
  waitForSync: () => mockWaitForSync(),
  clearLastSyncError: () => mockClearLastSyncError(),
  getSyncErrors: () => mockGetSyncErrors(),
}))
vi.mock('../../data/outbox.ts', () => ({
  pending: () => mockPending(),
}))
vi.mock('../../auth/auth.ts', () => ({
  signOut: () => mockSignOut(),
}))
vi.mock('../../data/db.ts', () => ({
  clearAll: () => mockClearAll(),
}))

const { getLogoutWarning, performLogout } = await import('./logout.ts')

describe('performLogout', () => {
  beforeEach(() => {
    order.length = 0
    vi.clearAllMocks()
  })

  it('waits for running sync, then calls signOut, then clearAll, then clears last sync error', async () => {
    const logoutPromise = performLogout()

    expect(order).toEqual(['waitForSync:start'])
    expect(mockSignOut).not.toHaveBeenCalled()
    expect(mockClearAll).not.toHaveBeenCalled()

    resolveSync()
    await logoutPromise

    expect(order).toEqual([
      'waitForSync:start',
      'waitForSync:end',
      'signOut',
      'clearAll',
      'clearLastSyncError',
    ])
  })

  it('getLogoutWarning returns null when empty and counts pending/rejected power entries', async () => {
    mockPending.mockResolvedValueOnce([])
    mockGetSyncErrors.mockResolvedValueOnce([])
    expect(await getLogoutWarning()).toBeNull()

    mockPending.mockResolvedValueOnce([
      { seq: 1, table: 'brooders', row: { id: 'br-1' } },
      { seq: 2, table: 'meter_readings', row: { id: 'mr-1' } },
    ])
    mockGetSyncErrors.mockResolvedValueOnce([
      { seq: 3, table: 'power_settings', id: 'f-1', code: '23514', message: 'bad rate' },
    ])
    expect(await getLogoutWarning()).toEqual({ pendingCount: 2, errorCount: 1 })
  })
})
