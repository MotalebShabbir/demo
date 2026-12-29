import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Modal } from '../../components/Modal.tsx'
import { useToast } from '../../components/Toast.tsx'
import { subscribeOutbox } from '../../data/db.ts'
import { fmtNumber } from '../../lib/format.ts'
import type { SyncErrorEntry } from '../../sync/push.ts'
import { getLastSyncError, getSyncErrors, subscribeSync } from '../../sync/sync.ts'
import { useSync } from '../../sync/useSync.ts'
import { BackupCard } from './BackupCard.tsx'
import { getLogoutWarning, performLogout } from './logout.ts'
import type { LogoutWarning } from './logout.ts'
import { RejectedEntriesCard } from './RejectedEntriesCard.tsx'

function formatLogoutWarning(warning: LogoutWarning): string {
  const parts: string[] = []
  if (warning.pendingCount > 0) {
    const noun = warning.pendingCount === 1 ? 'entry' : 'entries'
    parts.push(`${fmtNumber(warning.pendingCount)} pending ${noun}`)
  }
  if (warning.errorCount > 0) {
    const noun = warning.errorCount === 1 ? 'entry' : 'entries'
    parts.push(`${fmtNumber(warning.errorCount)} rejected ${noun}`)
  }
  return `You have ${parts.join(' and ')}. Logging out will clear all local data on this device.`
}

export function SettingsPage() {
  const { user } = useAuth()
  const { pendingCount, syncNow } = useSync()
  const showToast = useToast()
  const [syncErrors, setSyncErrors] = useState<SyncErrorEntry[]>([])
  const [lastError, setLastError] = useState<string | null>(() => getLastSyncError())
  const [syncing, setSyncing] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutWarning, setLogoutWarning] = useState<LogoutWarning | null>(null)
  const mountedRef = useRef(true)

  const refreshSyncState = useCallback(async () => {
    try {
      const errors = await getSyncErrors()
      if (!mountedRef.current) return
      setSyncErrors(errors)
      setLastError(getLastSyncError())
    } catch {
      // Keep previous entries if IndexedDB is unavailable.
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    let active = true
    void getSyncErrors()
      .then((errors) => {
        if (!active) return
        setSyncErrors(errors)
        setLastError(getLastSyncError())
      })
      .catch(() => {})
    const unsubSync = subscribeSync(() => {
      void refreshSyncState()
    })
    const unsubOutbox = subscribeOutbox(() => {
      void refreshSyncState()
    })
    return () => {
      active = false
      mountedRef.current = false
      unsubSync()
      unsubOutbox()
    }
  }, [refreshSyncState])

  async function handleSyncNow() {
    if (syncing || loggingOut) return
    setSyncing(true)
    try {
      const result = await syncNow()
      if (!mountedRef.current) return
      setLastError(getLastSyncError())
      await refreshSyncState()
      if (!result.ran) {
        showToast('Offline or signed out. Cannot sync right now.')
      } else if (result.error) {
        showToast(`Sync failed: ${result.error}`)
      } else if (result.failed.length === 0) {
        showToast('Sync complete.')
      }
    } finally {
      if (mountedRef.current) setSyncing(false)
    }
  }

  async function runLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await performLogout()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Logout failed.')
      if (mountedRef.current) setLoggingOut(false)
    }
  }

  async function handleLogoutClick() {
    if (loggingOut) return
    let warning: LogoutWarning | null = null
    try {
      warning = await getLogoutWarning()
    } catch {
      showToast('Could not check local pending data. Please try again.')
      return
    }
    if (!mountedRef.current) return
    if (warning) {
      setLogoutWarning(warning)
      return
    }
    await runLogout()
  }

  return (
    <div className="stack">
      <Card title="Account">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="tone-muted">Email</span>
          <strong>{user?.email ?? 'Unknown'}</strong>
        </div>
      </Card>

      <Card title="Sync">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="tone-muted">Pending entries</span>
          <strong>{fmtNumber(pendingCount)}</strong>
        </div>
        <div className="stack">
          <span className="tone-muted">Last sync error</span>
          <p className={lastError ? 'tone-expense' : 'tone-muted'} role={lastError ? 'alert' : undefined}>
            {lastError ?? 'None'}
          </p>
        </div>
        <Button variant="primary" onClick={() => { void handleSyncNow() }}>
          {syncing ? 'Syncing...' : 'Sync now'}
        </Button>
      </Card>

      <RejectedEntriesCard entries={syncErrors} />

      <BackupCard />

      <Card title="Session">
        <Button variant="danger" onClick={() => { void handleLogoutClick() }}>
          {loggingOut ? 'Logging out...' : 'Logout'}
        </Button>
      </Card>

      {logoutWarning && (
        <Modal
          title="Logout Warning"
          onClose={() => { if (!loggingOut) setLogoutWarning(null) }}
        >
          <div className="stack">
            <p>{formatLogoutWarning(logoutWarning)}</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button
                variant="secondary"
                onClick={() => { if (!loggingOut) setLogoutWarning(null) }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => { void runLogout() }}
              >
                {loggingOut ? 'Logging out...' : 'Confirm Logout'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
