import type { SyncStatus } from '../types.ts'

interface HeaderProps {
  title: string
  status: SyncStatus
}

const STATUS_LABELS: Record<SyncStatus, string> = {
  synced: 'Synced',
  pending: 'Pending',
  offline: 'Offline',
}

export function Header({ title, status }: HeaderProps) {
  return (
    <header className="app-header">
      <h1 className="app-header-title">{title}</h1>
      <span className="app-header-status">{STATUS_LABELS[status]}</span>
    </header>
  )
}
