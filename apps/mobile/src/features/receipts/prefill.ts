import type { ExpenseCategory } from '@settlr/api-types';

import { categoryLabel, categoryOption } from '@/features/expenses/categories';
import { type Cents, MAX_CENTS, eurosToCents } from '@/features/money/money';

import type { ReceiptScanResponse } from './scan-types';

/** Something about the receipt the person should know, shown in words. */
export type ReceiptNote =
  /** Not in euros: the amount is left empty, never filled in as if it were euros. */
  | { kind: 'not-euros'; currency: string | null; total: number | null }
  | { kind: 'currency-unknown' }
  | { kind: 'total-missing' }
  | { kind: 'date-ignored' }
  /** Settlr dates an expense when it's added. */
  | { kind: 'other-date'; date: string }
  /** Several pages were scanned and only the first one was read. */
  | { kind: 'extra-pages'; pages: number };

/** What a receipt fills in. Null: couldn't be read, so it's left for the person. */
export interface ReceiptPrefill {
  description: string | null;
  /** Always euros. */
  total: Cents | null;
  category: ExpenseCategory | null;
  notes: ReceiptNote[];
}

/** The fields of the add-expense form that a receipt can fill in. */
export interface ExpenseDraft {
  description: string;
  total: Cents | null;
  /** The amount field holds text that isn't an amount, e.g. "1.2.3" (then `total` is null). */
  unreadableTotal: boolean;
  category: string | null;
}

export const EMPTY_DRAFT: ExpenseDraft = { description: '', total: null, unreadableTotal: false, category: null };

export type DraftField = 'description' | 'total' | 'category';
const FIELDS: readonly DraftField[] = ['description', 'total', 'category'];

/** The API's answer as a prefill, or null when the answer makes no sense. */
export function toPrefill(response: ReceiptScanResponse, pages: number, today: string): ReceiptPrefill | null {
  const receipt: unknown = (response as Partial<ReceiptScanResponse> | undefined)?.receipt;
  if (typeof receipt !== 'object' || receipt === null) return null;
  const { description, total, currency, date, category } = receipt as Record<string, unknown>;
  const warnings: readonly unknown[] = Array.isArray(response.warnings) ? response.warnings : [];

  const code = typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : null;
  const inEuros = code === null ? !warnings.includes('currency_not_eur') : code === 'EUR';
  const read = typeof total === 'number' && Number.isFinite(total) && total > 0 ? total : null;
  const cents = read === null ? null : eurosToCents(read);
  const amount = inEuros && cents !== null && cents > 0 && cents <= MAX_CENTS ? cents : null;

  const notes: ReceiptNote[] = [];
  if (!inEuros) notes.push({ kind: 'not-euros', currency: code, total: read });
  else if (amount === null) notes.push({ kind: 'total-missing' });
  else if (code === null) notes.push({ kind: 'currency-unknown' });
  if (pages > 1) notes.push({ kind: 'extra-pages', pages });
  if (warnings.includes('date_ignored')) notes.push({ kind: 'date-ignored' });
  else if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date !== today) {
    notes.push({ kind: 'other-date', date });
  }

  return {
    description: (typeof description === 'string' && description.trim()) || null,
    total: amount,
    category: typeof category === 'string' ? (categoryOption(category)?.value as ExpenseCategory | undefined) ?? null : null,
    notes,
  };
}

/** Today on this device as YYYY-MM-DD. */
export function localDay(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function sameValue(a: string | number | null, b: string | number | null): boolean {
  return (typeof a === 'string' ? a.trim() : a) === (typeof b === 'string' ? b.trim() : b);
}

/** True when the field holds something the person put there (not empty, not from the last receipt). */
function isTyped(field: DraftField, draft: ExpenseDraft, previous: ReceiptPrefill | null): boolean {
  if (field === 'total' && draft.unreadableTotal) return true;
  const value = draft[field];
  if (value === null || (typeof value === 'string' && !value.trim())) return false;
  return previous === null || !sameValue(value, previous[field]);
}

/** The fields where the receipt says something else than what the person already entered. */
export function prefillConflicts(
  draft: ExpenseDraft,
  previous: ReceiptPrefill | null,
  prefill: ReceiptPrefill,
): DraftField[] {
  return FIELDS.filter(
    (field) => prefill[field] !== null && isTyped(field, draft, previous) && !sameValue(draft[field], prefill[field]),
  );
}

/**
 * Fills the form in. What the person entered stays unless `replace` is true (they said so); what
 * came from an earlier receipt always goes, also when the new one has nothing to put there.
 */
export function applyPrefill(
  draft: ExpenseDraft,
  previous: ReceiptPrefill | null,
  prefill: ReceiptPrefill,
  replace: boolean,
): ExpenseDraft {
  const fills = (field: DraftField) => !isTyped(field, draft, previous) || (replace && prefill[field] !== null);
  return {
    description: fills('description') ? (prefill.description ?? '') : draft.description,
    total: fills('total') ? prefill.total : draft.total,
    unreadableTotal: fills('total') ? false : draft.unreadableTotal,
    category: fills('category') ? prefill.category : draft.category,
  };
}

/** What the receipt says about the given fields, one per line: "Amount: €42.50". */
export function describeFields(
  prefill: ReceiptPrefill,
  fields: readonly DraftField[],
  format: (cents: Cents) => string,
): string {
  return fields
    .map((field) => {
      if (field === 'description') return `Description: ${prefill.description}`;
      if (field === 'total') return `Amount: ${prefill.total === null ? '' : format(prefill.total)}`;
      return `Category: ${categoryLabel(prefill.category)}`;
    })
    .join('\n');
}

/** "USD 23.50": with the code, because "$" can be several currencies. */
function foreignAmount(total: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code' }).format(total);
  } catch {
    return `${currency} ${total}`;
  }
}

function longDate(date: string, locale: string): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
  const value = new Date(year, month - 1, day);
  try {
    return new Intl.DateTimeFormat(locale, options).format(value);
  } catch {
    return new Intl.DateTimeFormat('en-US', options).format(value);
  }
}

/** A note in words. "not-euros" goes under a title that already says the receipt isn't in euros. */
export function noteText(note: ReceiptNote, locale: string): string {
  switch (note.kind) {
    case 'not-euros': {
      const amount =
        note.currency === null
          ? ''
          : note.total === null
            ? `It's in ${note.currency}. `
            : `It says ${foreignAmount(note.total, note.currency, locale)}. `;
      return `${amount}Settlr only handles euros, so enter the amount in euros.`;
    }
    case 'currency-unknown':
      return "The receipt doesn't show a currency. Check that the amount is in euros.";
    case 'total-missing':
      return "The total couldn't be read. Enter the amount yourself.";
    case 'date-ignored':
      return "The date on the receipt couldn't be used. The expense gets today's date.";
    case 'other-date':
      return `The receipt is from ${longDate(note.date, locale)}. The expense gets today's date.`;
    case 'extra-pages':
      return `You scanned ${note.pages} pages. Only the first one was read.`;
  }
}
