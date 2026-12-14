import type { ExpenseCategory } from '@settlr/api-types';

import { categoryLabel } from '@/features/expenses/categories';
import { type Cents, centsToEuros } from '@/features/money/money';

import type { ParsedReceipt } from './parse/parse-receipt';

/** Something about the receipt the person should know, shown in words. */
export type ReceiptNote =
  /**
   * Not in euros: the amount is left empty, never filled in as if it were euros. `currency` is a
   * code, or the printed sign when that can be several currencies ("$").
   */
  | { kind: 'not-euros'; currency: string; total: Cents | null }
  | { kind: 'currency-unknown' }
  /** More than one amount could be the total, or it couldn't be read with certainty. */
  | { kind: 'total-unclear' }
  | { kind: 'refund' }
  /** These aren't on the receipt or couldn't be read. */
  | { kind: 'missing'; fields: DraftField[] }
  /** Settlr dates an expense when it's added. */
  | { kind: 'other-date'; date: string };

/** What a receipt fills in. Null: not found or not certain, so it's left for the person. */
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

/** What was read as a prefill, or null when there's nothing in it for the form. */
export function toPrefill(receipt: ParsedReceipt, today: string): ReceiptPrefill | null {
  const { description, total, currency, date, category, warnings } = receipt;
  const foreign = currency !== null && currency !== 'EUR';
  if (description === null && total === null && category === null) return null;

  const notes: ReceiptNote[] = [];
  if (foreign) notes.push({ kind: 'not-euros', currency, total });
  else if (warnings.includes('refund')) notes.push({ kind: 'refund' });
  else if (warnings.includes('total-unclear')) notes.push({ kind: 'total-unclear' });
  const explained = notes.length > 0;

  const missing = FIELDS.filter((field) => receipt[field] === null && !(field === 'total' && explained));
  if (missing.length > 0) notes.push({ kind: 'missing', fields: missing });
  if (total !== null && currency === null) notes.push({ kind: 'currency-unknown' });
  if (date !== null && date !== today) notes.push({ kind: 'other-date', date });

  return { description, total: foreign ? null : total, category, notes };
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

/** "USD 23.50": with the code, because "$" can be several currencies. "$23.50" if that's all there is. */
function foreignAmount(total: Cents, currency: string, locale: string): string {
  const amount = centsToEuros(total);
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code' }).format(amount);
  } catch {
    return /[a-z]/i.test(currency) ? `${amount.toFixed(2)} ${currency}` : `${currency}${amount.toFixed(2)}`;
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

const FIELD_NAMES: Record<DraftField, string> = {
  description: "the shop's name",
  total: 'the amount',
  category: 'the category',
};

/** A note in words. "not-euros" goes under a title that already says the receipt isn't in euros. */
export function noteText(note: ReceiptNote, locale: string): string {
  switch (note.kind) {
    case 'not-euros': {
      const says =
        note.total === null ? `It's in ${note.currency}.` : `It says ${foreignAmount(note.total, note.currency, locale)}.`;
      return `${says} Settlr only handles euros, so enter the amount in euros.`;
    }
    case 'currency-unknown':
      return "The receipt doesn't show a currency. Check that the amount is in euros.";
    case 'total-unclear':
      return "It isn't clear which amount is the total. Enter it yourself.";
    case 'refund':
      return 'This looks like a refund, so the amount is empty.';
    case 'missing': {
      const names = note.fields.map((field) => FIELD_NAMES[field]);
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
      return `Couldn't find ${list}. Fill ${names.length > 1 ? 'them' : 'it'} in yourself.`;
    }
    case 'other-date':
      return `The receipt is from ${longDate(note.date, locale)}. The expense gets today's date.`;
  }
}
