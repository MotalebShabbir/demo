export type Species = 'chicken' | 'quail' | 'duck'

export type BatchStatus = 'active' | 'closed'

export type TxType =
  | 'opening'
  | 'income'
  | 'loan_in'
  | 'loan_open'
  | 'deposit'
  | 'saving_out'
  | 'expense'
  | 'saving'
  | 'insurance'
  | 'installment'
  | 'withdraw'
  | 'transfer'

export type Account = 'cash' | 'bank' | 'bkash' | 'nagad'

export interface Death {
  date: string
  count: number
  reason: string
}

export interface Farm {
  id: string
  owner_id: string
  name: string
}

export interface Batch {
  id: string
  farm_id: string
  name: string
  species: Species
  egg_count: number
  set_date: string
  hatched_count: number | null
  infertile_count?: number | null
  deaths?: Death[]
  status: BatchStatus
  updated_at: string
  deleted: boolean
}

export interface LoanTerms {
  total: number
  count: number
  every: 'week' | 'month'
  /** months between installments when every = 'month' (default 1, yearly = 12) */
  step?: number
  first: string
  paid: number
}

export interface Transaction {
  loan_id?: string | null
  loan?: LoanTerms | null
  id: string
  farm_id: string
  date: string
  description: string
  type: TxType
  amount: number
  is_asset: boolean
  batch_id: string | null
  reverses_id: string | null
  group_id: string | null
  category?: string | null
  account?: Account | null
  to_account?: Account | null
  party?: string | null
  updated_at: string
  deleted: boolean
}

export interface Milestone {
  key: string
  label: string
  date: string
}

export interface Totals {
  cash: number
  income: number
  expense: number
  asset: number
}

export type SyncStatus = 'synced' | 'pending' | 'offline'

export type MeterMode = 'shared' | 'farm'

export type RateMode = 'fixed' | 'auto'

export interface Brooder {
  id: string
  farm_id: string
  name: string
  batch_id: string | null
  batch_name: string
  watts: number
  hours: number
  chicks: number
  updated_at: string
  deleted: boolean
}

export interface BrooderSnap {
  id: string
  name: string
  batch_id: string | null
  batch_name: string
  watts: number
  hours: number
  chicks: number
}

export interface MeterReading {
  id: string
  farm_id: string
  at: string
  kwh: number
  rate: number
  rate_mode: RateMode
  mode: MeterMode
  snapshot: BrooderSnap[]
  updated_at: string
  deleted: boolean
}

export interface PowerSettings {
  id: string
  farm_id: string
  rate: number
  meter_mode: MeterMode
  rate_mode: RateMode
  updated_at: string
  deleted: boolean
}

export interface PowerPeriodPart extends BrooderSnap {
  units: number
  cost: number
}

export interface PowerPeriod {
  reading_id: string
  from_at: string
  at: string
  prev_kwh: number
  kwh: number
  units: number
  days: number
  rate: number
  rate_mode: RateMode
  rate_estimated: boolean
  mode: MeterMode
  parts: PowerPeriodPart[]
  other: number
  invalid: boolean
}
