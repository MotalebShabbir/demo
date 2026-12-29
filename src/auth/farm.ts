import { supabase } from '../lib/supabase.ts'
import type { Farm } from '../types.ts'
import { currentUser, FARM_CACHE_KEY } from './auth.ts'

const DEFAULT_FARM_NAME = 'My Farm'

let inFlightUserId: string | null = null
let inFlightPromise: Promise<Farm> | null = null

export function readCachedFarm(ownerId?: string): Farm | null {
  try {
    const raw = localStorage.getItem(FARM_CACHE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      'owner_id' in parsed &&
      'name' in parsed &&
      typeof parsed.id === 'string' &&
      typeof parsed.owner_id === 'string' &&
      typeof parsed.name === 'string'
    ) {
      if (ownerId && parsed.owner_id !== ownerId) return null
      return parsed as Farm
    }
    return null
  } catch {
    return null
  }
}

function writeCachedFarm(farm: Farm | null): void {
  try {
    if (farm) {
      localStorage.setItem(FARM_CACHE_KEY, JSON.stringify(farm))
    } else {
      localStorage.removeItem(FARM_CACHE_KEY)
    }
  } catch {
    // Ignore storage quota or access errors.
  }
}

export function clearCachedFarm(): void {
  writeCachedFarm(null)
}

async function fetchOwnFarm(ownerId: string): Promise<Farm | null> {
  const { data, error } = await supabase
    .from('farms')
    .select('id, owner_id, name')
    .eq('owner_id', ownerId)
    .maybeSingle<Farm>()
  if (error) throw error
  return data
}

async function createOrFetchFarm(ownerId: string): Promise<Farm> {
  const existing = await fetchOwnFarm(ownerId)
  if (existing) {
    writeCachedFarm(existing)
    return existing
  }

  const { data, error } = await supabase
    .from('farms')
    .insert({ owner_id: ownerId, name: DEFAULT_FARM_NAME })
    .select('id, owner_id, name')
    .single<Farm>()

  if (error) {
    if (error.code === '23505') {
      const created = await fetchOwnFarm(ownerId)
      if (created) {
        writeCachedFarm(created)
        return created
      }
    }
    throw error
  }

  writeCachedFarm(data)
  return data
}

export async function ensureFarm(): Promise<Farm> {
  const user = await currentUser()
  if (!user) {
    throw new Error('Not signed in')
  }

  const cached = readCachedFarm(user.id)
  if (cached) return cached

  if (inFlightPromise && inFlightUserId === user.id) {
    return inFlightPromise
  }

  inFlightUserId = user.id
  inFlightPromise = createOrFetchFarm(user.id).finally(() => {
    inFlightUserId = null
    inFlightPromise = null
  })

  return inFlightPromise
}
