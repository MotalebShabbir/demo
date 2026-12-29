import { getAll, restoreLocalBackup } from '../data/db.ts'
import type { OutboxWrite } from '../data/db.ts'
import { pending } from '../data/outbox.ts'
import { nowLocal, today } from '../lib/dates.ts'
import { checkOnlineEmptyAccount } from '../sync/backupCheck.ts'
import { syncNow } from '../sync/sync.ts'
import type { SyncResult } from '../sync/sync.ts'
import type { Transaction } from '../types.ts'
import { BACKUP_VERSION, validateBackupJson } from './backupValidate.ts'
import type { BackupData, BackupFile } from './backupValidate.ts'

export { BACKUP_VERSION, validateBackupJson } from './backupValidate.ts'
export type {
  BackupData,
  BackupFile,
  BackupValidationResult,
} from './backupValidate.ts'

export interface ExportPrepResult {
  backup: BackupFile
  warnings: string[]
}

export interface RestoreResult {
  ok: boolean
  restored: number
  syncResult?: SyncResult
  error?: string
}

export function buildBackupFile(
  data: BackupData,
  exportedAt: string = nowLocal(),
): BackupFile {
  return {
    version: BACKUP_VERSION,
    exported_at: exportedAt,
    data,
  }
}

export function orderTransactionsForRestore(
  transactions: readonly Transaction[],
): Transaction[] {
  const originals: Transaction[] = []
  const reversals: Transaction[] = []
  for (const tx of transactions) {
    if (tx.reverses_id === null) {
      originals.push(tx)
    } else {
      reversals.push(tx)
    }
  }
  return [...originals, ...reversals]
}

export function isDifferentFarmBackup(
  backup: BackupFile,
  farmId: string,
): boolean {
  const { batches, transactions, brooders, meter_readings, power_settings } =
    backup.data
  return (
    batches.some((r) => r.farm_id !== farmId) ||
    transactions.some((r) => r.farm_id !== farmId) ||
    brooders.some((r) => r.farm_id !== farmId) ||
    meter_readings.some((r) => r.farm_id !== farmId) ||
    power_settings.some((r) => r.farm_id !== farmId)
  )
}

function getOrCreateMappedId(
  map: Map<string, string>,
  oldId: string,
  newId: () => string,
): string {
  const existing = map.get(oldId)
  if (existing) return existing
  const created = newId()
  map.set(oldId, created)
  return created
}

function requireMappedId(
  map: Map<string, string>,
  oldId: string,
  label: string,
): string {
  const mapped = map.get(oldId)
  if (!mapped) {
    throw new Error(`Missing mapped ID for ${label} "${oldId}".`)
  }
  return mapped
}

export function buildRestoreEntries(
  backup: BackupFile,
  farmId: string,
  newId: () => string = () => crypto.randomUUID(),
): OutboxWrite[] {
  const remapIds = isDifferentFarmBackup(backup, farmId)
  const batchIdMap = new Map<string, string>()
  const txIdMap = new Map<string, string>()
  const groupIdMap = new Map<string, string>()
  const brooderIdMap = new Map<string, string>()
  const entries: OutboxWrite[] = []

  if (remapIds) {
    for (const row of backup.data.batches) {
      batchIdMap.set(row.id, newId())
    }
    for (const row of backup.data.transactions) {
      txIdMap.set(row.id, newId())
    }
    for (const row of backup.data.brooders) {
      brooderIdMap.set(row.id, newId())
    }
  }

  for (const row of backup.data.batches) {
    entries.push({
      table: 'batches',
      row: {
        ...row,
        id: remapIds ? requireMappedId(batchIdMap, row.id, 'batch') : row.id,
        farm_id: farmId,
      },
    })
  }
  for (const row of orderTransactionsForRestore(backup.data.transactions)) {
    const id = remapIds ? requireMappedId(txIdMap, row.id, 'transaction') : row.id
    const batch_id =
      row.batch_id === null
        ? null
        : remapIds
          ? requireMappedId(batchIdMap, row.batch_id, 'batch')
          : row.batch_id
    const reverses_id =
      row.reverses_id === null
        ? null
        : remapIds
          ? requireMappedId(txIdMap, row.reverses_id, 'transaction')
          : row.reverses_id
    const group_id =
      row.group_id === null
        ? null
        : remapIds
          ? getOrCreateMappedId(groupIdMap, row.group_id, newId)
          : row.group_id
    entries.push({
      table: 'transactions',
      row: {
        ...row, id, farm_id: farmId, batch_id, reverses_id, group_id,
        loan_id: row.loan_id && remapIds ? requireMappedId(txIdMap, row.loan_id, 'transaction') : (row.loan_id ?? null),
      },
    })
  }
  for (const row of backup.data.brooders) {
    const id = remapIds ? requireMappedId(brooderIdMap, row.id, 'brooder') : row.id
    const batch_id =
      row.batch_id === null
        ? null
        : remapIds
          ? requireMappedId(batchIdMap, row.batch_id, 'batch')
          : row.batch_id
    entries.push({
      table: 'brooders',
      row: { ...row, id, farm_id: farmId, batch_id },
    })
  }
  for (const row of backup.data.meter_readings) {
    const id = remapIds ? newId() : row.id
    const snapshot = remapIds
      ? row.snapshot.map((snap) => ({
          ...snap,
          id: getOrCreateMappedId(brooderIdMap, snap.id, newId),
          batch_id:
            snap.batch_id === null
              ? null
              : getOrCreateMappedId(batchIdMap, snap.batch_id, newId),
        }))
      : row.snapshot.map((snap) => ({ ...snap }))
    entries.push({
      table: 'meter_readings',
      row: {
        ...row,
        id,
        farm_id: farmId,
        at: row.at.slice(0, 16),
        snapshot,
      },
    })
  }
  for (const row of backup.data.power_settings) {
    entries.push({
      table: 'power_settings',
      row: {
        ...row,
        id: farmId,
        farm_id: farmId,
      },
    })
  }

  return entries
}

export async function readLocalBackup(): Promise<BackupData> {
  const [batches, transactions, brooders, meter_readings, power_settings] =
    await Promise.all([
      getAll('batches'),
      getAll('transactions'),
      getAll('brooders'),
      getAll('meter_readings'),
      getAll('power_settings'),
    ])
  return { batches, transactions, brooders, meter_readings, power_settings }
}

export function downloadBackup(backup: BackupFile, dateStr: string = today()): void {
  const filename = `our-agro-backup-${dateStr}.json`
  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)

  URL.revokeObjectURL(url)
}

export async function prepareExport(): Promise<ExportPrepResult> {
  const warnings: string[] = []
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false

  if (offline) {
    warnings.push(
      'You are offline. Changes on other devices may not be included.',
    )
  } else {
    const syncRes = await syncNow()
    if (!syncRes.ran) {
      warnings.push(
        'Could not sync before export (offline or signed out). Local data will be exported.',
      )
    } else if (syncRes.error) {
      warnings.push(
        `Sync failed (${syncRes.error}). Local data will be exported.`,
      )
    }
  }

  const pendingItems = await pending()
  if (pendingItems.length > 0) {
    const noun = pendingItems.length === 1 ? 'entry is' : 'entries are'
    warnings.push(
      `${pendingItems.length} pending ${noun} not synced to the server yet.`,
    )
  }

  const data = await readLocalBackup()
  const backup = buildBackupFile(data)
  const validation = validateBackupJson(JSON.stringify(backup))
  if (!validation.ok) {
    warnings.push(`Backup validation failed: ${validation.error}`)
  }
  return { backup, warnings }
}

export async function executeRestore(
  backup: BackupFile,
  farmId: string,
): Promise<RestoreResult> {
  const guard = await checkOnlineEmptyAccount(farmId)
  if (!guard.ok) {
    return { ok: false, restored: 0, error: guard.error }
  }

  let entries: OutboxWrite[]
  try {
    entries = buildRestoreEntries(backup, farmId)
    await restoreLocalBackup(entries)
  } catch (err) {
    return {
      ok: false,
      restored: 0,
      error: err instanceof Error ? err.message : 'Restore failed.',
    }
  }

  const syncResult = await syncNow()
  if (!syncResult.ran || syncResult.error) {
    return {
      ok: true,
      restored: entries.length,
      syncResult,
      error: syncResult.error ?? 'Backup saved locally, but sync could not run.',
    }
  }
  if (syncResult.failed.length > 0) {
    return {
      ok: true,
      restored: entries.length,
      syncResult,
      error: `${syncResult.failed.length} entry(s) were rejected during sync. Check Rejected entries below.`,
    }
  }
  return { ok: true, restored: entries.length, syncResult }
}
