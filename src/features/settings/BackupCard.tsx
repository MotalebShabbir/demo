import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider.tsx'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Modal } from '../../components/Modal.tsx'
import { useToast } from '../../components/Toast.tsx'
import type { DataStore } from '../../data/db.ts'
import {
  downloadBackup,
  executeRestore,
  isDifferentFarmBackup,
  prepareExport,
  validateBackupJson,
} from '../../export/backup.ts'
import type { BackupFile } from '../../export/backup.ts'
import { fmtDate, fmtNumber } from '../../lib/format.ts'
import { checkOnlineEmptyAccount } from '../../sync/backupCheck.ts'

const TABLE_LABELS: Record<DataStore, string> = {
  batches: 'Batches',
  transactions: 'Transactions',
  brooders: 'Brooders',
  meter_readings: 'Meter readings',
  power_settings: 'Power settings',
}

interface PendingRestore {
  backup: BackupFile
  counts: Record<DataStore, number>
  deletedCounts: Record<DataStore, number>
}

interface PendingExport {
  backup: BackupFile
  warnings: string[]
}

function formatExportDate(raw: string): string {
  const datePart = raw.slice(0, 10)
  const timePart = raw.length >= 16 ? ` ${raw.slice(11, 16)}` : ''
  try {
    return `${fmtDate(datePart)}${timePart}`
  } catch {
    return raw
  }
}

export function BackupCard() {
  const { farm } = useAuth()
  const showToast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [pendingExport, setPendingExport] = useState<PendingExport | null>(null)
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null)

  const busy = exporting || checking || restoring

  async function handleExportClick() {
    if (busy) return
    setStatusError(null)
    setExporting(true)
    try {
      const result = await prepareExport()
      if (result.warnings.length > 0) {
        setPendingExport(result)
        return
      }
      downloadBackup(result.backup)
      showToast('Backup exported.')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed.'
      setStatusError(msg)
      showToast(msg)
    } finally {
      setExporting(false)
    }
  }

  function handleConfirmExport() {
    if (!pendingExport) return
    downloadBackup(pendingExport.backup)
    setPendingExport(null)
    showToast('Backup exported with warnings.')
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || busy) return
    setStatusError(null)

    if (!farm) {
      const msg = 'Farm is not loaded yet. Please try again.'
      setStatusError(msg)
      showToast(msg)
      return
    }

    setChecking(true)
    try {
      const text = await file.text()
      const validation = validateBackupJson(text)
      if (!validation.ok) {
        setStatusError(validation.error)
        showToast(validation.error)
        return
      }

      const guard = await checkOnlineEmptyAccount(farm.id)
      if (!guard.ok) {
        setStatusError(guard.error)
        showToast(guard.error)
        return
      }

      setPendingRestore({
        backup: validation.backup,
        counts: validation.counts,
        deletedCounts: validation.deletedCounts,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read backup file.'
      setStatusError(msg)
      showToast(msg)
    } finally {
      setChecking(false)
    }
  }

  async function handleConfirmRestore() {
    if (!pendingRestore || !farm || restoring) return
    setRestoring(true)
    setStatusError(null)
    try {
      const result = await executeRestore(pendingRestore.backup, farm.id)
      setPendingRestore(null)
      if (!result.ok) {
        const msg = result.error ?? 'Restore failed.'
        setStatusError(msg)
        showToast(msg)
        return
      }
      if (result.error) {
        setStatusError(result.error)
        showToast(result.error)
      } else {
        showToast(`Restored ${fmtNumber(result.restored)} records.`)
      }
    } finally {
      setRestoring(false)
    }
  }

  return (
    <Card title="Backup">
      <p className="tone-muted" style={{ fontSize: '0.9rem' }}>
        Export all records (including deleted rows) to one JSON file. Restore works only online on an empty account.
      </p>
      {statusError && (
        <p className="tone-expense" role="alert">
          {statusError}
        </p>
      )}
      <div className="form-grid-2">
        <Button
          variant="secondary"
          onClick={() => { void handleExportClick() }}
        >
          {exporting ? 'Exporting...' : 'Export backup'}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            if (!busy) fileInputRef.current?.click()
          }}
        >
          {checking ? 'Checking...' : restoring ? 'Restoring...' : 'Restore backup'}
        </Button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => { void handleFileSelected(e) }}
      />

      {pendingExport && (
        <Modal title="Export Warning" onClose={() => setPendingExport(null)}>
          <div className="stack">
            <ul className="notice-warning" style={{ paddingLeft: '1.75rem' }}>
              {pendingExport.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            <p>Do you still want to export local data from this device?</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button variant="secondary" onClick={() => setPendingExport(null)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleConfirmExport}>
                Export anyway
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {pendingRestore && (
        <Modal
          title="Confirm Restore"
          onClose={() => { if (!restoring) setPendingRestore(null) }}
        >
          <div className="stack">
            <p>
              Backup v{fmtNumber(pendingRestore.backup.version)} exported on{' '}
              <strong>{formatExportDate(pendingRestore.backup.exported_at)}</strong>.
            </p>
            <ul style={{ paddingLeft: '1.25rem' }}>
              {(Object.keys(TABLE_LABELS) as DataStore[]).map((key) => {
                const count = pendingRestore.counts[key]
                const deleted = pendingRestore.deletedCounts[key]
                return (
                  <li key={key}>
                    {TABLE_LABELS[key]}: <strong>{fmtNumber(count)}</strong>
                    {deleted > 0 ? ` (${fmtNumber(deleted)} deleted)` : ''}
                  </li>
                )
              })}
            </ul>
            <p className="tone-muted" style={{ fontSize: '0.9rem' }}>
              {farm && isDifferentFarmBackup(pendingRestore.backup, farm.id)
                ? 'This backup is from another farm. New IDs will be assigned to all records and references for the current farm.'
                : 'This backup is from the current farm. Existing IDs will be kept.'}
            </p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button
                variant="secondary"
                onClick={() => { if (!restoring) setPendingRestore(null) }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => { void handleConfirmRestore() }}
              >
                {restoring ? 'Restoring...' : 'Confirm Restore'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Card>
  )
}
