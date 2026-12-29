import { useCallback, useEffect, useState } from 'react'
import { subscribeOutbox } from '../data/db.ts'
import { pending } from '../data/outbox.ts'
import type { SyncStatus } from '../types.ts'
import { subscribeSync, syncNow } from './sync.ts'
import type { SyncResult } from './sync.ts'

export interface UseSyncValue {
  status: SyncStatus
  pendingCount: number
  syncNow: () => Promise<SyncResult>
}

function readOnline(): boolean {
  if (typeof navigator === 'undefined') return true
  return navigator.onLine
}

export function useSync(): UseSyncValue {
  const [online, setOnline] = useState<boolean>(readOnline)
  const [pendingCount, setPendingCount] = useState<number>(0)

  const refreshPending = useCallback(async () => {
    try {
      const items = await pending()
      setPendingCount(items.length)
    } catch {
      // Leave previous count if IndexedDB is unavailable.
    }
  }, [])

  useEffect(() => {
    let active = true
    void pending()
      .then((items) => {
        if (active) setPendingCount(items.length)
      })
      .catch(() => {})

    const handleOnline = () => {
      setOnline(true)
      void refreshPending()
    }
    const handleOffline = () => {
      setOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    const unsubOutbox = subscribeOutbox(() => {
      void refreshPending()
    })
    const unsubSync = subscribeSync(() => {
      void refreshPending()
    })

    return () => {
      active = false
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      unsubOutbox()
      unsubSync()
    }
  }, [refreshPending])

  const triggerSync = useCallback(async (): Promise<SyncResult> => {
    const result = await syncNow()
    await refreshPending()
    return result
  }, [refreshPending])

  const status: SyncStatus = !online
    ? 'offline'
    : pendingCount > 0
      ? 'pending'
      : 'synced'

  return { status, pendingCount, syncNow: triggerSync }
}
