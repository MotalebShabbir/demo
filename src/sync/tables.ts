import type { DataStore, StoreRowMap } from '../data/db.ts'
import type {
  Batch,
  Brooder,
  BrooderSnap,
  MeterReading,
  PowerSettings,
  Transaction,
} from '../types.ts'

export const POWER_TABLES = [
  'brooders',
  'meter_readings',
  'power_settings',
] as const

export type PowerTable = (typeof POWER_TABLES)[number]

export const SYNC_TABLES: readonly DataStore[] = [
  'batches',
  'transactions',
  ...POWER_TABLES,
]

export const TABLE_COLUMNS: Record<DataStore, string> = {
  batches:
    'id,farm_id,name,species,egg_count,set_date,hatched_count,status,infertile_count,deaths,updated_at,deleted',
  transactions:
    'id,farm_id,date,description,type,amount,is_asset,batch_id,reverses_id,group_id,category,party,account,to_account,loan_id,loan,updated_at,deleted',
  brooders:
    'id,farm_id,name,batch_id,batch_name,watts,hours,chicks,updated_at,deleted',
  meter_readings:
    'id,farm_id,at,kwh,rate,rate_mode,mode,snapshot,updated_at,deleted',
  power_settings: 'id,farm_id,rate,meter_mode,rate_mode,updated_at,deleted',
}

export function isPowerTable(table: DataStore): table is PowerTable {
  return (
    table === 'brooders' ||
    table === 'meter_readings' ||
    table === 'power_settings'
  )
}

export function toPayload<S extends DataStore>(
  table: S,
  row: StoreRowMap[S],
): Record<string, unknown> {
  switch (table) {
    case 'batches': {
      const r = row as Batch
      return {
        id: r.id,
        farm_id: r.farm_id,
        name: r.name,
        species: r.species,
        egg_count: r.egg_count,
        set_date: r.set_date,
        hatched_count: r.hatched_count,
        infertile_count: r.infertile_count ?? null,
        deaths: r.deaths ?? [],
        status: r.status === 'closed' ? 'closed' : 'active',
        deleted: r.deleted,
      }
    }
    case 'transactions': {
      const r = row as Transaction
      return {
        id: r.id,
        farm_id: r.farm_id,
        date: r.date,
        description: r.description,
        type: r.type,
        amount: r.amount,
        is_asset: r.is_asset,
        batch_id: r.batch_id,
        reverses_id: r.reverses_id,
        group_id: r.group_id ?? null,
        category: r.category ?? null,
        party: r.party ?? null,
        account: r.account ?? null,
        to_account: r.to_account ?? null,
        loan_id: r.loan_id ?? null,
        loan: r.loan ?? null,
        deleted: r.deleted,
      }
    }
    case 'brooders': {
      const r = row as Brooder
      return {
        id: r.id,
        farm_id: r.farm_id,
        name: r.name,
        batch_id: r.batch_id,
        batch_name: r.batch_name,
        watts: r.watts,
        hours: r.hours,
        chicks: r.chicks,
        deleted: r.deleted,
      }
    }
    case 'meter_readings': {
      const r = row as MeterReading
      return {
        id: r.id,
        farm_id: r.farm_id,
        at: r.at,
        kwh: r.kwh,
        rate: r.rate,
        rate_mode: r.rate_mode === 'auto' ? 'auto' : 'fixed',
        mode: r.mode,
        snapshot: r.snapshot,
        deleted: r.deleted,
      }
    }
    case 'power_settings': {
      const r = row as PowerSettings
      return {
        id: r.id,
        farm_id: r.farm_id,
        rate: r.rate,
        meter_mode: r.meter_mode,
        rate_mode: r.rate_mode === 'auto' ? 'auto' : 'fixed',
        deleted: r.deleted,
      }
    }
  }
}

function normalizeSnap(raw: unknown): BrooderSnap {
  const s = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >
  return {
    id: String(s.id ?? ''),
    name: String(s.name ?? ''),
    batch_id: typeof s.batch_id === 'string' ? s.batch_id : null,
    batch_name: String(s.batch_name ?? ''),
    watts: Number(s.watts),
    hours: Number(s.hours),
    chicks: Number(s.chicks),
  }
}

export function normalizeRow<S extends DataStore>(
  table: S,
  raw: Record<string, unknown>,
): StoreRowMap[S] {
  switch (table) {
    case 'batches':
      return {
        ...(raw as unknown as Batch),
        hatched_count:
          raw.hatched_count === null || raw.hatched_count === undefined
            ? null
            : Number(raw.hatched_count),
        status: raw.status === 'closed' ? 'closed' : 'active',
        deleted: Boolean(raw.deleted),
      } as StoreRowMap[S]
    case 'transactions':
      return {
        ...(raw as unknown as Transaction),
        amount: Number(raw.amount),
        is_asset: Boolean(raw.is_asset),
        batch_id: typeof raw.batch_id === 'string' ? raw.batch_id : null,
        reverses_id:
          typeof raw.reverses_id === 'string' ? raw.reverses_id : null,
        group_id: typeof raw.group_id === 'string' ? raw.group_id : null,
        deleted: Boolean(raw.deleted),
      } as StoreRowMap[S]
    case 'brooders':
      return {
        ...(raw as unknown as Brooder),
        batch_id: typeof raw.batch_id === 'string' ? raw.batch_id : null,
        watts: Number(raw.watts),
        hours: Number(raw.hours),
        chicks: Number(raw.chicks),
        deleted: Boolean(raw.deleted),
      } as StoreRowMap[S]
    case 'meter_readings':
      return {
        ...(raw as unknown as MeterReading),
        at: typeof raw.at === 'string' ? raw.at.slice(0, 16) : '',
        kwh: Number(raw.kwh),
        rate: Number(raw.rate),
        rate_mode: raw.rate_mode === 'auto' ? 'auto' : 'fixed',
        mode: raw.mode === 'farm' ? 'farm' : 'shared',
        snapshot: Array.isArray(raw.snapshot)
          ? raw.snapshot.map(normalizeSnap)
          : [],
        deleted: Boolean(raw.deleted),
      } as StoreRowMap[S]
    case 'power_settings':
      return {
        ...(raw as unknown as PowerSettings),
        rate: Number(raw.rate),
        meter_mode: raw.meter_mode === 'farm' ? 'farm' : 'shared',
        rate_mode: raw.rate_mode === 'auto' ? 'auto' : 'fixed',
        deleted: Boolean(raw.deleted),
      } as StoreRowMap[S]
  }
}
