export interface SplitShareInput {
  batch_id: string
  amount: number
}

export interface ValidatedSplitShare {
  batch_id: string
  amount: number
  poisha: number
}

const AMOUNT_INPUT_RE = /^\d+(?:\.\d{1,2})?$/

export function toPoisha(amount: number): number | null {
  if (!Number.isFinite(amount) || amount <= 0 || amount >= 1e12) return null
  if (Number(amount.toFixed(2)) !== amount) return null
  return Math.round(amount * 100)
}

export function parseAmountPoisha(raw: string): number | null {
  const trimmed = raw.trim()
  if (!AMOUNT_INPUT_RE.test(trimmed)) return null
  return toPoisha(Number(trimmed))
}

export function poishaToAmount(poisha: number): number {
  return Number((poisha / 100).toFixed(2))
}

export function poishaToString(poisha: number): string {
  return (poisha / 100).toFixed(2)
}

export function splitEquallyPoisha(
  totalPoisha: number,
  count: number,
): number[] {
  if (!Number.isInteger(totalPoisha) || totalPoisha <= 0) {
    throw new Error('Amount must be greater than 0')
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('Select at least 1 batch')
  }
  const base = Math.floor(totalPoisha / count)
  if (base <= 0) {
    throw new Error('Each split share must be greater than 0')
  }
  const remainder = totalPoisha % count
  return Array.from({ length: count }, (_, i) =>
    i < remainder ? base + 1 : base,
  )
}

export function validateSplitShares(
  totalPoisha: number,
  splits: readonly SplitShareInput[],
): ValidatedSplitShare[] {
  if (!Number.isInteger(totalPoisha) || totalPoisha <= 0) {
    throw new Error('Amount must be greater than 0')
  }
  if (splits.length < 2) {
    throw new Error('Select at least 2 batches to split')
  }
  const seen = new Set<string>()
  const out: ValidatedSplitShare[] = []
  let sumPoisha = 0

  for (const split of splits) {
    const batch_id = split.batch_id.trim()
    if (!batch_id) {
      throw new Error('Batch ID is required for every split share')
    }
    if (seen.has(batch_id)) {
      throw new Error('Each batch can only appear once in a split entry')
    }
    seen.add(batch_id)

    if (!Number.isFinite(split.amount) || split.amount <= 0) {
      throw new Error('Each split share must be greater than 0')
    }
    const poisha = toPoisha(split.amount)
    if (poisha === null) {
      throw new Error('Each split share must have at most 2 decimal places')
    }
    sumPoisha += poisha
    out.push({ batch_id, amount: poishaToAmount(poisha), poisha })
  }

  if (sumPoisha !== totalPoisha) {
    throw new Error('Split amounts must equal the total amount')
  }
  return out
}
