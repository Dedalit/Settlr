// Divides an expense in whole cents, so the shares always add up exactly to the total. Same rules as
// the app (apps/mobile/src/features/expenses/split.ts): change them in both places.

export interface Share {
  userId: number
  cents: number
}

/** 100% in hundredths of a percent, so 33.33% is 3_333. */
export const FULL_PERCENT = 10_000

/** Divides `total` into whole parts that differ by at most 1; the first ones get what's left over. */
export function splitEvenly(total: number, count: number): number[] {
  const base = Math.floor(total / count)
  return Array.from({ length: count }, (_, i) => base + (i < total % count ? 1 : 0))
}

/** Leftover cents go to the payer first (when they take part), then to the others in order. */
export function equalShares(total: number, userIds: number[], payerId: number | null): Share[] {
  const order = [...userIds.filter((id) => id === payerId), ...userIds.filter((id) => id !== payerId)]
  const parts = splitEvenly(total, order.length)
  return userIds.map((userId) => ({ userId, cents: parts[order.indexOf(userId)] }))
}

/**
 * Shares by percentages, which must add up to FULL_PERCENT. Rounded down, then the leftover cents go
 * to the shares that lost the most in rounding, ties to the earlier person.
 */
export function percentageShares(total: number, entries: { userId: number; basisPoints: number }[]): Share[] {
  // The total is taken apart so that the products stay exact for large amounts.
  const whole = Math.floor(total / FULL_PERCENT)
  const parts = entries.map(({ userId, basisPoints }) => {
    const rest = (total % FULL_PERCENT) * basisPoints
    return { userId, cents: whole * basisPoints + Math.floor(rest / FULL_PERCENT), lost: rest % FULL_PERCENT }
  })
  const leftover = total - parts.reduce((acc, part) => acc + part.cents, 0)
  // The sort is stable, so ties keep their order.
  for (const part of [...parts].sort((a, b) => b.lost - a.lost).slice(0, leftover)) part.cents += 1
  return parts.map(({ userId, cents }) => ({ userId, cents }))
}
