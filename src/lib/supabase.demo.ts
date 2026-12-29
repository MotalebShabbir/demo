// Demo mode (`pnpm demo`): a fake Supabase that keeps everything in this browser.
// No network request is made and no .env file is needed.
import type { SupabaseClient } from '@supabase/supabase-js'
import { clearAll } from '../data/db.ts'

type Row = Record<string, unknown>
type Db = Record<string, Row[]>

const DB_KEY = 'agro.demo.server'
const OUT_KEY = 'agro.demo.signedOut'
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const USER = { id: uid(1), email: 'demo@agro.test' }
const FARM = uid(2)

const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86400000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function seed(): Db {
  const stamp = new Date().toISOString()
  const base = { farm_id: FARM, updated_at: stamp, deleted: false }
  const batch = (id: string, name: string, species: string, egg_count: number, set: number, extra: Row = {}) =>
    ({ ...base, id, name, species, egg_count, set_date: day(set), hatched_count: null, infertile_count: null, deaths: [], status: 'active', ...extra })
  const tx = (id: string, offset: number, type: string, amount: number, description: string, extra: Row = {}) =>
    ({ ...base, id, date: day(offset), type, amount, description, is_asset: false, batch_id: null, reverses_id: null,
      group_id: null, category: null, party: null, account: 'cash', to_account: null, loan_id: null, loan: null, ...extra })
  const brooder = { id: uid(301), name: 'Brooder 1', batch_id: uid(102), batch_name: 'Quail batch 2', watts: 100, hours: 20, chicks: 60 }
  const reading = (id: string, offset: number, kwh: number) =>
    ({ ...base, id, at: `${day(offset)}T09:00`, kwh, rate: 8.5, rate_mode: 'fixed', mode: 'shared', snapshot: [brooder] })

  return {
    farms: [{ id: FARM, owner_id: USER.id, name: 'Demo Farm' }],
    batches: [
      batch(uid(101), 'Chicken batch 3', 'chicken', 50, -15),
      batch(uid(102), 'Quail batch 2', 'quail', 80, -28, { hatched_count: 62, infertile_count: 9, deaths: [{ date: day(-6), count: 2, reason: 'Cold' }] }),
      batch(uid(103), 'Duck batch 1', 'duck', 30, -90, { hatched_count: 21, infertile_count: 4, status: 'closed' }),
    ],
    transactions: [
      tx(uid(201), -100, 'opening', 20000, 'Opening balance'),
      tx(uid(202), -90, 'expense', 900, 'Duck eggs', { batch_id: uid(103), category: 'Eggs' }),
      tx(uid(203), -45, 'income', 3150, 'Sold ducklings', { batch_id: uid(103) }),
      tx(uid(204), -40, 'expense', 6500, 'Incubator', { is_asset: true, category: 'Equipment' }),
      tx(uid(205), -30, 'loan_in', 10000, 'Loan from Samity', { party: 'Samity', account: 'bank', loan: { total: 11000, count: 10, every: 'week', first: day(-23), paid: 0 } }),
      tx(uid(206), -28, 'expense', 800, 'Quail eggs', { batch_id: uid(102), category: 'Eggs' }),
      tx(uid(207), -23, 'installment', 1000, 'Installment: Samity', { party: 'Samity', account: 'bank', loan_id: uid(205) }),
      tx(uid(208), -15, 'expense', 750, 'Chicken eggs', { batch_id: uid(101), category: 'Eggs' }),
      tx(uid(209), -9, 'expense', 1200, 'Chick feed', { batch_id: uid(102), category: 'Feed' }),
      tx(uid(210), -3, 'income', 2400, 'Sold quail chicks', { batch_id: uid(102), account: 'bkash' }),
      tx(uid(211), -1, 'saving', 500, 'Monthly saving'),
    ],
    brooders: [{ ...base, ...brooder }],
    meter_readings: [reading(uid(401), -10, 1200), reading(uid(402), -5, 1224), reading(uid(403), -1, 1244)],
    power_settings: [{ ...base, id: FARM, rate: 8.5, meter_mode: 'shared', rate_mode: 'fixed' }],
  }
}

function load(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) return JSON.parse(raw) as Db
  } catch { /* start fresh */ }
  const db = seed()
  save(db)
  return db
}

function save(db: Db) {
  localStorage.setItem(DB_KEY, JSON.stringify(db))
}

// Supports only the query methods this app calls.
function from(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  let inserted: Row | null = null
  const rows = () => inserted ? [inserted] : (load()[table] ?? []).filter((r) => filters.every((f) => f(r)))
  const one = async () => ({ data: rows()[0] ?? null, error: null })
  const q = {
    select: () => q,
    order: () => q,
    limit: () => q,
    or: () => q, // paging only; demo tables never fill one page
    eq: (col: string, val: unknown) => (filters.push((r) => r[col] === val), q),
    gte: (col: string, val: string) => (filters.push((r) => Date.parse(String(r[col])) >= Date.parse(val)), q),
    maybeSingle: one,
    single: one,
    insert(row: Row) {
      const db = load()
      inserted = { id: crypto.randomUUID(), ...row }
      ;(db[table] ??= []).push(inserted)
      save(db)
      return q
    },
    async upsert(row: Row, opts?: { ignoreDuplicates?: boolean }) {
      const db = load()
      const list = (db[table] ??= [])
      const i = list.findIndex((r) => r.id === row.id)
      const next = { ...row, updated_at: new Date().toISOString() }
      if (i < 0) list.push(next)
      else if (!opts?.ignoreDuplicates) list[i] = next
      save(db)
      return { error: null }
    },
    then: (resolve: (v: { data: Row[]; error: null }) => unknown) => resolve({ data: rows(), error: null }),
  }
  return q
}

type Listener = (event: string, session: { user: typeof USER } | null) => void
const listeners = new Set<Listener>()
const session = () => localStorage.getItem(OUT_KEY) ? null : { user: USER }

async function signIn() {
  localStorage.removeItem(OUT_KEY)
  listeners.forEach((l) => l('SIGNED_IN', session()))
  return { data: { user: USER, session: session() }, error: null }
}

const auth = {
  signUp: signIn,
  signInWithPassword: signIn,
  async signOut() {
    localStorage.setItem(OUT_KEY, '1')
    listeners.forEach((l) => l('SIGNED_OUT', null))
    return { error: null }
  },
  getSession: async () => ({ data: { session: session() }, error: null }),
  onAuthStateChange(l: Listener) {
    listeners.add(l)
    return { data: { subscription: { unsubscribe: () => listeners.delete(l) } } }
  },
}

export const supabase = { from, auth } as unknown as SupabaseClient

// Demo toolbar: wipes this browser's data, then starts empty or with demo data.
async function reset(empty: boolean) {
  if (!confirm('এই browser-এর সব demo data মুছে যাবে। চালিয়ে যাবেন?')) return
  await clearAll()
  for (const key of ['agro.auth.user', 'agro.auth.farm', OUT_KEY]) localStorage.removeItem(key)
  const db = seed()
  save(empty ? { farms: db.farms } : db)
  location.reload()
}

if (typeof document !== 'undefined') {
  const bar = document.createElement('div')
  bar.style.cssText = 'display:flex;gap:8px;justify-content:center;padding:6px;background:#fde68a;color:#222;font-size:13px'
  bar.append('DEMO')
  for (const [label, empty] of [['ডাটা খালি করুন', true], ['ডেমো ডাটা', false]] as const) {
    const b = document.createElement('button')
    b.textContent = label
    b.onclick = () => void reset(empty)
    bar.append(b)
  }
  document.body.prepend(bar)
}
