import type { Transaction } from '../types.ts'

export const EDIT_HOURS = 24

export function canEdit(t: Transaction, rows: readonly Transaction[], now = Date.now()) {
  return !t.reverses_id && t.type !== 'transfer'
    && now - Date.parse(t.updated_at) < EDIT_HOURS * 3600_000
    && !rows.some((r) => r.reverses_id === t.id)
}
