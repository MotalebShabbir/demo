import { signOut } from '../../auth/auth.ts'
import { clearAll } from '../../data/db.ts'
import { pending } from '../../data/outbox.ts'
import {
  clearLastSyncError,
  getSyncErrors,
  waitForSync,
} from '../../sync/sync.ts'

export interface LogoutWarning {
  pendingCount: number
  errorCount: number
}

export async function getLogoutWarning(): Promise<LogoutWarning | null> {
  const [pendingItems, errors] = await Promise.all([pending(), getSyncErrors()])
  if (pendingItems.length === 0 && errors.length === 0) return null
  return {
    pendingCount: pendingItems.length,
    errorCount: errors.length,
  }
}

export async function performLogout(): Promise<void> {
  await waitForSync()
  await signOut()
  await clearAll()
  clearLastSyncError()
}
