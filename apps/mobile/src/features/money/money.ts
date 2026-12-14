// Money is handled in whole cents (integers) everywhere in the app. The API speaks euros as
// JSON numbers, so values are converted once at the boundary with eurosToCents/centsToEuros.

export type Cents = number;

/** Largest amount accepted from input: €99,999,999.99. */
export const MAX_CENTS: Cents = 9_999_999_999;

export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/** Euros from the API (e.g. 12.34) to cents (1234). Rounds half away from zero. */
export function eurosToCents(euros: number): Cents {
  if (!Number.isFinite(euros)) throw new RangeError(`Not a finite amount: ${euros}`);
  // toPrecision(15) removes binary noise, e.g. 1.005 * 100 = 100.49999999999999 -> 100.5.
  const scaled = Number((Math.abs(euros) * 100).toPrecision(15));
  const cents = Math.round(scaled);
  return cents === 0 ? 0 : euros < 0 ? -cents : cents;
}

/** Cents to euros for API requests (1234 -> 12.34). */
export function centsToEuros(cents: Cents): number {
  assertCents(cents);
  return cents / 100;
}

export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const value of values) {
    assertCents(value);
    total += value;
  }
  return total;
}

/**
 * Splits `total` into `count` shares that differ by at most one cent and add up exactly to
 * `total`. The first shares get the extra cents.
 */
export function splitEvenly(total: Cents, count: number): Cents[] {
  assertCents(total);
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError(`Invalid number of shares: ${count}`);
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / count);
  const remainder = abs % count;
  return Array.from({ length: count }, (_, i) => {
    const share = sign * (base + (i < remainder ? 1 : 0));
    return share === 0 ? 0 : share;
  });
}

/**
 * Parses what the user typed into cents. Accepts a comma or a dot as the decimal separator
 * ("12,50", "12.50"), at most two decimals, optional thousands grouping in groups of three
 * ("1.234,56", "1,234.56", "1 234,56") and an optional € sign. Returns null for anything else,
 * including negative amounts and amounts above MAX_CENTS. A trailing separator ("12,") is
 * accepted so the value stays valid while typing.
 */
export function parseAmount(input: string): Cents | null {
  const text = input.replace(/[\s  €]/g, '');
  if (text === '' || !/^[0-9.,]+$/.test(text)) return null;

  let integerPart = text;
  let fractionPart = '';

  const lastSeparator = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
  if (lastSeparator !== -1) {
    const after = text.slice(lastSeparator + 1);
    const before = text.slice(0, lastSeparator);
    if (after.length <= 2) {
      // Decimal separator. The same character can't also be used for grouping ("1.234.56").
      if (before.includes(text.charAt(lastSeparator))) return null;
      integerPart = before;
      fractionPart = after;
    } else if (after.length !== 3) {
      return null;
    }
    // after.length === 3: a thousands separator ("1.234" is €1,234), handled below.
  }

  if (/[.,]/.test(integerPart)) {
    if (new Set(integerPart.replace(/\d/g, '')).size > 1) return null;
    const groups = integerPart.split(/[.,]/);
    const [first, ...rest] = groups;
    if (!first || first.length > 3 || rest.some((group) => group.length !== 3)) return null;
    integerPart = groups.join('');
  }

  if (integerPart === '' && fractionPart === '') return null;
  if (!/^\d*$/.test(integerPart) || !/^\d{0,2}$/.test(fractionPart)) return null;

  const cents = Number(integerPart || '0') * 100 + Number(fractionPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return null;
  return cents;
}

/** Cents as an editable value without grouping, e.g. 123456 -> "1234,56". */
export function formatAmountForInput(cents: Cents, decimalSeparator: string = ','): string {
  assertCents(cents);
  const abs = Math.abs(cents);
  const text = `${Math.floor(abs / 100)}${decimalSeparator}${String(abs % 100).padStart(2, '0')}`;
  return cents < 0 ? `-${text}` : text;
}

export interface FormatMoneyOptions {
  /** BCP 47 locale, e.g. "it-IT". Use the device locale (see useMoney). */
  locale: string;
  signDisplay?: 'auto' | 'always' | 'exceptZero' | 'never';
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Formats cents as euros in the given locale, e.g. 123456 -> "€1,234.56" (en-US), "1.234,56 €" (it-IT). */
export function formatMoney(cents: Cents, { locale, signDisplay = 'auto' }: FormatMoneyOptions): string {
  assertCents(cents);
  const key = `${locale}|${signDisplay}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    try {
      formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', signDisplay });
    } catch {
      formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR', signDisplay });
    }
    formatters.set(key, formatter);
  }
  return formatter.format(cents / 100);
}

function assertCents(value: number): void {
  if (!isCents(value)) throw new RangeError(`Not a whole number of cents: ${value}`);
}
