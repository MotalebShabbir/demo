import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase.ts'

const USER_CACHE_KEY = 'agro.auth.user'
export const FARM_CACHE_KEY = 'agro.auth.farm'

export function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      typeof parsed.id === 'string'
    ) {
      return parsed as User
    }
    return null
  } catch {
    return null
  }
}

export function writeCachedUser(user: User | null): void {
  try {
    if (user) {
      localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user))
    } else {
      localStorage.removeItem(USER_CACHE_KEY)
    }
  } catch {
    // Ignore storage quota or access errors.
  }
}

export async function signUp(email: string, password: string) {
  const { data, error } = await supabase.auth.signUp({ email, password })
  if (error) throw error
  if (data.session?.user) {
    writeCachedUser(data.session.user)
  }
  return data
}

export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })
  if (error) throw error
  writeCachedUser(data.user)
  return data
}

export async function signOut(): Promise<void> {
  writeCachedUser(null)
  try {
    localStorage.removeItem(FARM_CACHE_KEY)
  } catch {
    // Ignore storage access errors.
  }
  // 'local': other devices stay signed in, and it works offline.
  const { error } = await supabase.auth.signOut({ scope: 'local' })
  if (error) console.warn('Server sign-out failed:', error.message)
}

export async function currentUser(): Promise<User | null> {
  try {
    const { data, error } = await supabase.auth.getSession()
    if (data.session?.user) {
      writeCachedUser(data.session.user)
      return data.session.user
    }
    if (error && isAuthRetryableFetchError(error)) return readCachedUser()
    writeCachedUser(null)
    return null
  } catch {
    return readCachedUser()
  }
}
