import type { Row } from './rows';
import { plain } from './text';

/**
 * ISO 4217 code, or only the printed sign when several currencies share it ("$"). Null when the
 * receipt doesn't say.
 */
export type Currency = string | null;

const EURO = /€|(?<![A-Z])EUR(?:O|OS)?(?![A-Z])/;
const CODES =
  /(?<![A-Z])(USD|GBP|CHF|SEK|NOK|DKK|ISK|PLN|CZK|HUF|RON|BGN|RSD|ALL|MKD|TRY|UAH|JPY|CNY|AUD|CAD|NZD|MXN|BRL|THB|MAD|EGP|AED|ILS|INR|SGD|HKD|KRW|ZAR)(?![A-Z])/g;
/** The codes that are also words: they count only right next to an amount. */
const WORDS = new Set(['ALL', 'TRY', 'MAD', 'RON']);
const AMOUNT_AFTER = /^\s{0,2}[-–]?\d/;
const AMOUNT_BEFORE = /\d\s{0,2}$/;

/** "Italian" enough to be in euros: the tax number, the document's name, or "IVA" on it. */
const ITALIAN = /\bP\.? ?IVA\b|\bPARTITA IVA\b|\bP\.I\.|DOCUMENTO COMMERCIALE|\bDI CUI IVA\b|\bIMPONIBILE\b/;
/** Tax numbers of countries with the euro: "DE812706034", "ATU12345678", "IE1234567X", a French SIRET. */
const EURO_TAX_NUMBER =
  /\b(?:ATU\d{8}|BE0?\d{9}|DE\d{9}|FR[A-Z0-9]{2}\d{9}|IE\d{7}[A-Z]{1,2}|NL\d{9}B\d{2}|ES[A-Z]\d{7}[A-Z0-9]|PT\d{9}|LU\d{8}|IT\d{11})\b|\bSIRET\b|\b[CN]\.?I\.?F\b.{0,3}[A-Z]?-?\d{8}/;

/** The currency of the total. Amounts next to the total count more than the rest of the receipt. */
export function findCurrency(rows: readonly Row[], totalRows: readonly Row[]): Currency {
  const all = rows.map(({ text }) => currencySigns(text));
  const text = rows.map((row) => plain(row.text)).join('\n');
  const italian = ITALIAN.test(text);
  const byTotal = totalRows.map((row) => currencySigns(row.text));

  const inEurope = italian || EURO_TAX_NUMBER.test(text) || all.some(({ euro }) => euro);

  for (const places of [byTotal, all]) {
    // A small "€" is sometimes read as "$".
    const foreign = places.flatMap((place) => place.foreign).filter((sign) => sign !== '$' || !inEurope);
    const euro = places.some((place) => place.euro);
    // Italian receipts sometimes mention what a foreign card is charged.
    if (euro && (foreign.length === 0 || italian)) return 'EUR';
    // Swiss shops print both: what counts there is the other currency.
    if (foreign.length > 0) return exact(foreign, text);
  }
  if (/\bCHE-?\d{3}/.test(text)) return 'CHF';
  return inEurope ? 'EUR' : null;
}

/** The currencies printed on a row. */
export function currencySigns(text: string): { euro: boolean; foreign: string[] } {
  const upper = plain(text);
  const foreign = [...upper.matchAll(CODES)].flatMap(({ 0: code, index }) => {
    const near = AMOUNT_AFTER.test(upper.slice(index + code.length)) || AMOUNT_BEFORE.test(upper.slice(0, index));
    return near || !WORDS.has(code) ? [code] : [];
  });
  if (/£\s?\d|\d\s?£/.test(text)) foreign.push('GBP');
  if (/\$\s?\d|\d\s?\$/.test(text)) foreign.push('$');
  if (/\d\s?(?:zł|ZŁ)/.test(text)) foreign.push('PLN');
  if (/\d\s?Kč/i.test(text)) foreign.push('CZK');
  if (/(?:¥\s?\d|\d\s?¥)/.test(text)) foreign.push('JPY');
  if (/\d\s?Ft\b/.test(text)) foreign.push('HUF');
  if (/\bkr\.?\s?\d|\d\s?kr\b/i.test(text)) foreign.push('kr');
  return { euro: EURO.test(upper), foreign };
}

/** The code when there is one; "$" and "kr" only when nothing on the receipt says which. */
function exact(foreign: readonly string[], text: string): string {
  const code = foreign.find((sign) => /^[A-Z]{3}$/.test(sign));
  if (code) return code;
  const anywhere = [...text.matchAll(CODES)].map(({ 0: found }) => found).filter((found) => !WORDS.has(found));
  return anywhere[0] ?? foreign[0]!;
}
