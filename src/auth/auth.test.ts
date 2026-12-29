import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetSession = vi.fn()
const mockSignOut = vi.fn()

vi.mock('../lib/supabase.ts', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      signOut: (options?: unknown) => mockSignOut(options),
    },
  },
}))

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
})

const {
  FARM_CACHE_KEY,
  currentUser,
  readCachedUser,
  signOut,
  writeCachedUser,
} = await import('./auth.ts')

const USER = {
  id: 'user-1',
  email: 'a@example.com',
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
  created_at: '2026-12-27T00:00:00.000Z',
}

describe('auth', () => {
  beforeEach(() => {
    storage.clear()
    vi.clearAllMocks()
    mockSignOut.mockResolvedValue({ error: null })
  })

  it('returns cached user on offline retryable fetch error', async () => {
    writeCachedUser(USER)
    mockGetSession.mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    })

    const result = await currentUser()
    expect(result).toEqual(USER)
    expect(readCachedUser()).toEqual(USER)
  })

  it('returns null and clears cache when there is no session', async () => {
    writeCachedUser(USER)
    mockGetSession.mockResolvedValue({
      data: { session: null },
      error: null,
    })

    const result = await currentUser()
    expect(result).toBeNull()
    expect(readCachedUser()).toBeNull()
  })

  it('calls supabase.auth.signOut with scope local and clears cache', async () => {
    writeCachedUser(USER)
    storage.set(FARM_CACHE_KEY, JSON.stringify({ id: 'farm-1' }))

    await signOut()
    expect(mockSignOut).toHaveBeenCalledTimes(1)
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(readCachedUser()).toBeNull()
    expect(storage.get(FARM_CACHE_KEY)).toBeUndefined()
  })
})
