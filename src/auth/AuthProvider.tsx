import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase.ts'
import type { Farm } from '../types.ts'
import { currentUser, readCachedUser, writeCachedUser } from './auth.ts'
import { clearCachedFarm, ensureFarm, readCachedFarm } from './farm.ts'

interface AuthContextValue {
  user: User | null
  farm: Farm | null
  loading: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [farm, setFarm] = useState<Farm | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let timerId: number | undefined

    async function loadFarm(targetUser: User) {
      const cached = readCachedFarm(targetUser.id)
      if (cached && active) {
        setFarm(cached)
        return
      }
      try {
        const loaded = await ensureFarm()
        if (active) setFarm(loaded)
      } catch (err) {
        console.error('Failed to ensure farm:', err)
      }
    }

    async function init() {
      const cachedUser = readCachedUser()
      if (cachedUser) {
        // Show the app at once; an offline session check can take 25 seconds.
        setUser(cachedUser)
        setFarm(readCachedFarm(cachedUser.id))
        setLoading(false)
      }
      try {
        const initialUser = await currentUser()
        if (!active) return
        setUser(initialUser)
        if (initialUser) {
          await loadFarm(initialUser)
        } else {
          clearCachedFarm()
          setFarm(null)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void init()

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return

      if (event === 'SIGNED_OUT') {
        // Being offline never emits this, so the session is really gone.
        writeCachedUser(null)
        clearCachedFarm()
        setUser(null)
        setFarm(null)
        return
      }

      if (
        (event === 'SIGNED_IN' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED') &&
        session?.user
      ) {
        const nextUser = session.user
        writeCachedUser(nextUser)
        setUser(nextUser)
        setFarm((prev) => (prev && prev.owner_id === nextUser.id ? prev : null))
        if (timerId !== undefined) window.clearTimeout(timerId)
        timerId = window.setTimeout(() => {
          void loadFarm(nextUser)
        }, 0)
      }
    })

    return () => {
      active = false
      if (timerId !== undefined) window.clearTimeout(timerId)
      data.subscription.unsubscribe()
    }
  }, [])

  const value = useMemo(
    () => ({ user, farm, loading }),
    [user, farm, loading],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// oxlint-disable-next-line react/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return ctx
}
