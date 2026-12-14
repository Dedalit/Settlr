import { type Cents, parseAmount } from '@/features/money/money';

import type { Row } from './rows';

/** The most the app accepts from a receipt: 100,000.00. */
export const MAX_RECEIPT_CENTS: Cents = 10_000_000;

export interface Amount {
  /** Negative for discounts and refunds. */
  cents: Cents;
  confidence: number;
  /** A digit or the decimal sign had to be put right: only believed when something else confirms it. */
  repaired: boolean;
}

// Numbered groups only: in Hermes (the app's JavaScript engine), matchAll returns no named ones.
//
// 1234,56 | 1.234,56 | 1,234.56 | 1'234.56 | 1 234,56, with a stray space around the decimal sign.
// Not part of a longer number, date, time or percentage. Groups: minus, minus, whole, group sign,
// rest, minus after it ("1,00-").
const CLEAN =
  /(?<![\d.,:/])(?<![A-Z]{2}|\d[-/ ]|\d\s?x\s?)([-–−]\s?)?(?:[€$£]\s?)?([-–−])?(\d{1,3}(?:([.,' ])\d{3}(?:\4\d{3})*)?|\d{4,6}) ?[.,] ?(\d{2})(?![\d%]|\s%|[.,:/]\d)(\s?[-–−](?![\d\s]*\d))?/gu;

// The same with letters that look like digits, at least one real digit, and no grouping.
const SLIPPED = /(?<![\w.,])([\dOoQIl|SB]{1,4}) ?[.,] ?([\dOoQIl|SB]{2})(?![\w%.,])/g;
/** The decimal sign is gone: "12 50" at the end of the row. */
const NO_SIGN = /(?<![\d.,:/-]|\d )(\d{1,4}) (\d{2})(?= ?(?:€|EURO?)?$)/g;

const CUT_OFF = /(?<![\d.,:/])(\d{1,3}(?:[.,]\d{3})*|\d{4,6})[.,](\d)(?:[^\d\s.,%]|$)/g;

/** Every amount on a row with exactly two decimals, left to right. */
export function rowAmounts(row: Row): Amount[] {
  return row.pieces.flatMap((piece) => amountsIn(piece.text, piece.confidence));
}

export function amountsIn(text: string, confidence = 1): Amount[] {
  const found: Amount[] = [];
  for (const match of text.matchAll(CLEAN)) {
    const [all, minus, minus2, whole = '', group, rest = '', after] = match;
    const cents = parseAmount(`${whole.replace(/[.,' ]/g, '')},${rest}`);
    if (cents === null || cents > MAX_RECEIPT_CENTS) continue;
    // "(1,00)" and "($1.00)" are negative too.
    const inBrackets = text.charAt(match.index - 1) === '(' && text.charAt(match.index + all.length) === ')';
    const negative = inBrackets || Boolean(minus ?? minus2 ?? after);
    // "6 416,60" can be "€ 416,60": a space between groups isn't proof of a thousand.
    found.push({ cents: negative ? -cents || 0 : cents, confidence, repaired: group === ' ' });
  }
  return found;
}

/**
 * Second try on a row that is known to hold an amount ("TOTALE") and where none was found: common
 * slips of the reader, like "I2,5O" and "12 50".
 */
export function repairedAmounts(row: Row): Amount[] {
  for (const pattern of [SLIPPED, NO_SIGN]) {
    const found = row.pieces.flatMap(({ text, confidence }) =>
      [...text.matchAll(pattern)].flatMap(([, whole = '', rest = '']): Amount[] => {
        if (!/\d/.test(whole + rest)) return [];
        const cents = parseAmount(`${digits(whole)},${digits(rest)}`);
        if (cents === null || cents > MAX_RECEIPT_CENTS) return [];
        const negative = /[-–−]\s?[€$£]?\s?$/.test(text.slice(0, text.indexOf(whole)));
        return [{ cents: negative ? -cents : cents, confidence, repaired: true }];
      }),
    );
    if (found.length > 0) return found;
  }
  return [];
}

/**
 * "12,5" followed by something that isn't a digit: the last one couldn't be read. Returns the
 * amount with a 0 there; the real one is up to 9 cents more.
 */
export function cutOffAmount(row: Row): Cents | null {
  const found = row.pieces.flatMap(({ text }) => [...text.matchAll(CUT_OFF)]);
  const [, whole = '', rest = ''] = found.at(-1) ?? [];
  return found.length === 1 ? parseAmount(`${whole.replace(/[.,]/g, '')},${rest}0`) : null;
}

function digits(text: string): string {
  return text.replace(/[OoQ]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
}
