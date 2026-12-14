// How an expense is divided between its participants. Everything is in whole cents, and every
// split adds up exactly to the total: leftover cents are handed out one by one, never lost or
// invented by rounding.

import type { CreateExpenseRequest } from '@settlr/api-types';

import { type Cents, centsToEuros, splitEvenly } from '@/features/money';

export type SplitMode = 'equal' | 'amounts' | 'percentages';

/** Hundredths of a percent: 100% is 10_000, 33.33% is 3_333. */
export type BasisPoints = number;

export const FULL_PERCENT: BasisPoints = 10_000;

export interface Share {
  userId: number;
  cents: Cents;
}

export type SplitProblem =
  /** No amount yet, or not more than zero. */
  | { code: 'no_total' }
  /** Nobody selected to split with. */
  | { code: 'no_participants' }
  /** Some participants' fields can't be read (e.g. "12,345" or "120%"). */
  | { code: 'invalid_entries'; userIds: number[] }
  /** The custom amounts don't add up. `difference` is the sum minus the total (positive: too much). */
  | { code: 'amounts_mismatch'; difference: Cents }
  /** The percentages don't add up to 100%. `difference` is the sum minus 100% (positive: too much). */
  | { code: 'percentages_mismatch'; difference: BasisPoints };

export type SplitResult = { ok: true; shares: Share[] } | { ok: false; problem: SplitProblem };

export interface SplitInput {
  mode: SplitMode;
  /** The expense amount in cents, or null while empty or invalid. */
  total: Cents | null;
  /** The selected participants, in display order. */
  participantIds: readonly number[];
  /** Who paid. With an equal split they take the leftover cents first, so nobody else pays extra. */
  payerId?: number | null;
  /**
   * Custom amounts per participant: undefined means the field is empty (counts as 0), null means
   * what was typed can't be read.
   */
  amounts?: Readonly<Record<number, Cents | null | undefined>>;
  /** Percentages per participant, same convention as `amounts`. */
  percentages?: Readonly<Record<number, BasisPoints | null | undefined>>;
}

/**
 * Splits `total` equally. Shares differ by at most one cent; the extra cents go to the payer first
 * (when they take part) and then to the others in order.
 */
export function equalShares(total: Cents, participantIds: readonly number[], payerId?: number | null): Share[] {
  if (participantIds.length === 0) return [];
  const order = orderPayerFirst(participantIds, payerId);
  const parts = splitEvenly(total, order.length);
  const byId = new Map(order.map((userId, index) => [userId, parts[index]!]));
  return participantIds.map((userId) => ({ userId, cents: byId.get(userId)! }));
}

/**
 * Splits `total` by percentages that add up to exactly 100%. Each share is rounded down to the
 * cent, then the leftover cents go to the shares that lost the most in rounding (largest
 * remainder), ties to the earlier participant. The shares always add up to `total`, and a
 * participant at 0% always gets 0.
 */
export function percentageShares(
  total: Cents,
  entries: readonly { userId: number; basisPoints: BasisPoints }[],
): Share[] {
  assertWholeCents(total);
  if (total < 0) throw new RangeError('The total must not be negative');
  let sum = 0;
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.basisPoints) || entry.basisPoints < 0) {
      throw new RangeError(`Invalid percentage: ${entry.basisPoints}`);
    }
    sum += entry.basisPoints;
  }
  if (sum !== FULL_PERCENT) throw new RangeError(`Percentages add up to ${sum / 100}%, not 100%`);

  // total * basisPoints stays below 2^53 for every total up to MAX_CENTS.
  const parts = entries.map((entry, index) => {
    const exact = total * entry.basisPoints;
    return { index, cents: Math.floor(exact / FULL_PERCENT), remainder: exact % FULL_PERCENT };
  });
  let leftover = total - parts.reduce((acc, part) => acc + part.cents, 0);
  const byRemainder = [...parts].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const part of byRemainder) {
    if (leftover === 0) break;
    part.cents += 1;
    leftover -= 1;
  }
  return entries.map((entry, index) => ({ userId: entry.userId, cents: parts[index]!.cents }));
}

/** Works out every participant's share, or says what's wrong with the form. */
export function computeSplit(input: SplitInput): SplitResult {
  const { mode, total, participantIds, payerId } = input;
  if (total === null || !Number.isSafeInteger(total) || total <= 0) return fail({ code: 'no_total' });
  const ids = unique(participantIds);
  if (ids.length === 0) return fail({ code: 'no_participants' });

  if (mode === 'equal') return { ok: true, shares: equalShares(total, ids, payerId) };

  const values = mode === 'amounts' ? input.amounts : input.percentages;
  const invalid = ids.filter((id) => {
    const value = values?.[id];
    return value === null || (value !== undefined && (!Number.isSafeInteger(value) || value < 0));
  });
  if (invalid.length > 0) return fail({ code: 'invalid_entries', userIds: invalid });

  const entered = ids.map((userId) => ({ userId, value: values?.[userId] ?? 0 }));
  const sum = entered.reduce((acc, entry) => acc + entry.value, 0);

  if (mode === 'amounts') {
    if (sum !== total) return fail({ code: 'amounts_mismatch', difference: sum - total });
    return { ok: true, shares: entered.map(({ userId, value }) => ({ userId, cents: value })) };
  }

  if (mode === 'percentages') {
    if (sum !== FULL_PERCENT) return fail({ code: 'percentages_mismatch', difference: sum - FULL_PERCENT });
    return {
      ok: true,
      shares: percentageShares(
        total,
        entered.map(({ userId, value }) => ({ userId, basisPoints: value })),
      ),
    };
  }

  throw new Error(`Unknown split mode: ${String(mode)}`);
}

/**
 * Parses a typed percentage into basis points. Accepts a comma or a dot and at most two decimals
 * ("33", "33,3", "33.33", "12,5 %"), from 0 to 100. Returns null for anything else.
 */
export function parsePercentage(input: string): BasisPoints | null {
  const text = input.replace(/[\s %]/g, '');
  const match = /^(\d{1,3})?(?:[.,](\d{0,2}))?$/.exec(text);
  if (!match || (!match[1] && !match[2])) return null;
  const value = Number(match[1] ?? '0') * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return value <= FULL_PERCENT ? value : null;
}

/** Basis points as an editable value, e.g. 3333 -> "33,33", 5000 -> "50". */
export function formatPercentageForInput(basisPoints: BasisPoints, decimalSeparator: string = ','): string {
  const whole = Math.floor(basisPoints / 100);
  const fraction = basisPoints % 100;
  if (fraction === 0) return String(whole);
  const digits = String(fraction).padStart(2, '0').replace(/0$/, '');
  return `${whole}${decimalSeparator}${digits}`;
}

/** Basis points for display, e.g. 3333 -> "33.33%" in the given locale. */
export function formatPercentage(basisPoints: BasisPoints, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(basisPoints / FULL_PERCENT);
  } catch {
    return `${basisPoints / 100}%`;
  }
}

interface ExpenseDraftBase {
  description: string;
  total: Cents;
  payerId: number;
  shares: readonly Share[];
  category?: string | null;
  clientId: string;
}

/** An expense in a group, or with a friend (the API uses or creates your two-person group). */
export type ExpenseDraft = ExpenseDraftBase &
  ({ groupId: number; friendId?: undefined } | { friendId: number; groupId?: undefined });

/**
 * The POST /api/expenses body. People whose share is 0 are left out (they aren't part of the
 * expense); amounts are converted to euros here, at the boundary. A friend expense sends only
 * `friendId`, never a `groupId`.
 */
export function buildCreateExpenseRequest(draft: ExpenseDraft): CreateExpenseRequest {
  const splits = draft.shares
    .filter((share) => share.cents > 0)
    .map((share) => ({ userId: share.userId, amount: centsToEuros(share.cents) }));
  const sum = draft.shares.reduce((acc, share) => acc + share.cents, 0);
  if (sum !== draft.total) throw new RangeError('The shares must add up to the total');
  return {
    description: draft.description.trim(),
    amount: centsToEuros(draft.total),
    paidByUserId: draft.payerId,
    ...(draft.friendId !== undefined ? { friendId: draft.friendId } : { groupId: draft.groupId }),
    splits,
    ...(draft.category ? { category: draft.category } : {}),
    clientId: draft.clientId,
  };
}

function orderPayerFirst(ids: readonly number[], payerId?: number | null): number[] {
  if (payerId === undefined || payerId === null || !ids.includes(payerId)) return [...ids];
  return [payerId, ...ids.filter((id) => id !== payerId)];
}

function unique(ids: readonly number[]): number[] {
  return [...new Set(ids)];
}

function fail(problem: SplitProblem): SplitResult {
  return { ok: false, problem };
}

function assertWholeCents(value: number): void {
  if (!Number.isSafeInteger(value)) throw new RangeError(`Not a whole number of cents: ${value}`);
}
