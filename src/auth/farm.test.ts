import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Farm } from '../types.ts'

const mockGetSession = vi.fn()
const mockMaybeSingle = vi.fn()
const mockSingle = vi.fn()
const mockInsert = vi.fn()

vi.mock('../lib/supabase.ts', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => mockMaybeSingle(),
        }),
      }),
      insert: (payload: unknown) => {
        mockInsert(payload)
        return {
          select: () => ({
            single: () => mockSingle(),
          }),
        }
      },
    }),
  },
}))

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
})

const { FARM_CACHE_KEY } = await import('./auth.ts')
const { ensureFarm } = await import('./farm.ts')

const USER = { id: 'user-1', email: 'a@example.com' }
const FARM: Farm = { id: 'farm-1', owner_id: 'user-1', name: 'My Farm' }

describe('ensureFarm', () => {
  beforeEach(() => {
    storage.clear()
    vi.clearAllMocks()
    mockGetSession.mockResolvedValue({
      data: { session: { user: USER } },
      error: null,
    })
  })

  it('returns cached farm for the same owner without querying', async () => {
    storage.set(FARM_CACHE_KEY, JSON.stringify(FARM))
    const result = await ensureFarm()
    expect(result).toEqual(FARM)
    expect(mockMaybeSingle).not.toHaveBeenCalled()
    expect(mockInsert).not.toHaveBeenCalled()
  })

  it('ignores cached farm belonging to another owner', async () => {
    storage.set(
      FARM_CACHE_KEY,
      JSON.stringify({ id: 'farm-x', owner_id: 'user-other', name: 'Other' }),
    )
    mockMaybeSingle.mockResolvedValue({ data: FARM, error: null })
    const result = await ensureFarm()
    expect(result).toEqual(FARM)
    expect(mockInsert).not.toHaveBeenCalled()
  })

  it('creates "My Farm" only once for concurrent calls', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })
    mockSingle.mockResolvedValue({ data: FARM, error: null })

    const [a, b] = await Promise.all([ensureFarm(), ensureFarm()])
    expect(a).toEqual(FARM)
    expect(b).toEqual(FARM)
    expect(mockInsert).toHaveBeenCalledTimes(1)
    expect(mockInsert).toHaveBeenCalledWith({
      owner_id: 'user-1',
      name: 'My Farm',
    })
  })

  it('recovers from 23505 unique violation by fetching existing farm', async () => {
    mockMaybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: FARM, error: null })
    mockSingle.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate key value' },
    })

    const result = await ensureFarm()
    expect(result).toEqual(FARM)
    expect(mockMaybeSingle).toHaveBeenCalledTimes(2)
  })
})
