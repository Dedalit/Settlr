import type { ExpenseCategory } from '@settlr/api-types';

import type { Cents } from '@/features/money/money';

import type { TextPage } from '../../../../modules/receipt-text';
import { rowAmounts } from './amounts';
import { type Currency, findCurrency } from './currency';
import { findDate, findDates } from './dates';
import { rowKind } from './labels';
import { type Row, pageRows } from './rows';
import { findShop } from './shop';
import { plain } from './text';
import { type TotalResult, findTotal } from './total';

export type ReceiptWarning =
  /** More than one amount could be the total, or the only one can't be trusted. */
  | 'total-unclear'
  /** Money back. */
  | 'refund';

/** What a receipt says. Null: it isn't there, or it isn't certain. */
export interface ParsedReceipt {
  description: string | null;
  /** In `currency`, which may not be euros. */
  total: Cents | null;
  currency: Currency;
  /** YYYY-MM-DD, within the last 2 years and at most tomorrow. */
  date: string | null;
  category: ExpenseCategory | null;
  warnings: ReceiptWarning[];
}

/**
 * Reads a receipt from the text on its photos (the pages of one receipt, in order). Null when this
 * doesn't look like a receipt at all. `today` is YYYY-MM-DD.
 */
export function parseReceipt(pages: readonly TextPage[], today: string): ParsedReceipt | null {
  const { rows, total } = readRows(pages);
  if (total.cents === null && !looksLikeReceipt(rows.map((row) => row.text), rows.flatMap(rowAmounts).length)) return null;

  const currency = findCurrency(rows, total.rows);
  return {
    ...findShop(rows),
    total: total.cents,
    currency,
    date: findDate(rows.map((row) => row.text), today, currency === '$' || currency === 'USD'),
    warnings:
      total.problem === 'unclear' ? ['total-unclear'] : total.problem === 'refund' ? ['refund'] : [],
  };
}

/** On curled paper, how many rows the prices can be off from where they seem to belong. */
const BENDS = [0.5, -0.5, 1, -1];

/**
 * The rows and their total. When that isn't certain, the prices may belong to other rows than they
 * seem to: then a different pairing is right if two independent sums on the receipt say so.
 */
function readRows(pages: readonly TextPage[]): { rows: Row[]; total: TotalResult } {
  const read = (bend: number) => {
    const rows = pages.flatMap((page) => pageRows(page, bend));
    return { rows, total: findTotal(rows) };
  };
  const straight = read(0);
  if (straight.total.cents !== null || straight.total.problem === 'refund') return straight;
  return BENDS.map(read).find(({ total }) => total.cents !== null && total.votes >= 2) ?? straight;
}

/** At least two things that receipts have and other papers don't. */
function looksLikeReceipt(texts: readonly string[], amounts: number): boolean {
  const kinds = new Set(texts.map(rowKind));
  const signs = [
    amounts >= 2,
    kinds.has('total') || kinds.has('subtotal'),
    kinds.has('paid') || kinds.has('card') || kinds.has('cash'),
    texts.some((text) => findDates(text).length > 0),
    texts.some((text) => /\bP\.? ?IVA\b|\bPARTITA IVA\b|\bVAT\b|DOCUMENTO COMMERCIALE|\b(?:SCONTRINO|RICEVUTA|FATTURA|RECEIPT|RECHNUNG)\b/.test(plain(text))),
  ];
  return signs.filter(Boolean).length >= 2;
}
