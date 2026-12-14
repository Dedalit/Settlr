import { plain } from './text';

export interface FoundDate {
  /** YYYY-MM-DD; null when there's no such day. */
  date: string | null;
  /** The same numbers with the month first, for receipts from the US. */
  monthFirst: string | null;
}

// Italian, English, German, French and Spanish, as `plain` writes them.
const MONTHS: readonly (readonly string[])[] = [
  ['GENNAIO', 'JANUARY', 'JANUAR', 'JANVIER', 'ENERO'],
  ['FEBBRAIO', 'FEBRUARY', 'FEBRUAR', 'FEVRIER', 'FEBRERO'],
  ['MARZO', 'MARCH', 'MARZ', 'MARS'],
  ['APRILE', 'APRIL', 'AVRIL', 'ABRIL'],
  ['MAGGIO', 'MAY', 'MAI', 'MAYO'],
  ['GIUGNO', 'JUNE', 'JUNI', 'JUIN', 'JUNIO'],
  ['LUGLIO', 'JULY', 'JULI', 'JUILLET', 'JULIO'],
  ['AGOSTO', 'AUGUST', 'AOUT'],
  ['SETTEMBRE', 'SEPTEMBER', 'SEPTEMBRE', 'SEPTIEMBRE'],
  ['OTTOBRE', 'OCTOBER', 'OKTOBER', 'OCTOBRE', 'OCTUBRE'],
  ['NOVEMBRE', 'NOVEMBER', 'NOVIEMBRE'],
  ['DICEMBRE', 'DECEMBER', 'DEZEMBER', 'DECEMBRE', 'DICIEMBRE'],
];

/** The whole name or a short form of it: "3 MARGHERITA" isn't a day in March. */
function monthNumber(word: string): number {
  return MONTHS.findIndex((names) => names.some((name) => name === word || (word.length <= 5 && name.startsWith(word)))) + 1;
}

const NUMBERS = /(?<!\d|\d[./-])(\d{1,2})([./-])\s?(\d{1,2})\2\s?(\d{4}|\d{2})(?!\d|[./-]\d)/g;
const YEAR_FIRST = /(?<!\d)(\d{4})([./-])(\d{1,2})\2(\d{1,2})(?!\d)/g;
const NAMED = /(?<!\d)(\d{1,2})[.\s-]{0,2}(?:DE\s)?([A-Z]{3,10})\.?[\s-]{0,2}(?:DE\s)?'?(\d{4}|\d{2})(?!\d|[.,]\d)/g;
const NAMED_MONTH_FIRST = /\b([A-Z]{3,9})\.?\s(\d{1,2}),?\s(\d{4})(?!\d)/g;

/** Every date in a text, whether it makes sense or not. */
export function findDates(text: string): FoundDate[] {
  const upper = plain(text);
  const found: FoundDate[] = [];
  for (const [, a = '', , b = '', year = ''] of upper.matchAll(NUMBERS)) {
    found.push({ date: day(year, b, a), monthFirst: day(year, a, b) });
  }
  for (const [, year = '', , month = '', date = ''] of upper.matchAll(YEAR_FIRST)) {
    const value = day(year, month, date);
    found.push({ date: value, monthFirst: value });
  }
  const named = [
    ...[...upper.matchAll(NAMED)].map(([, date = '', month = '', year = '']) => ({ date, month, year })),
    ...[...upper.matchAll(NAMED_MONTH_FIRST)].map(([, month = '', date = '', year = '']) => ({ date, month, year })),
  ];
  for (const { date, month, year } of named) {
    const number = monthNumber(month);
    if (number === 0) continue;
    const value = day(year, String(number), date);
    found.push({ date: value, monthFirst: value });
  }
  return found;
}

function day(year: string, month: string, date: string): string | null {
  const [y, m, d] = [Number(year) + (year.length === 2 ? 2000 : 0), Number(month), Number(date)];
  const real = new Date(Date.UTC(y, m - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Dates next to these words are about something else than the purchase. */
const OTHER_DATES =
  /\b(?:SCAD\w*|VALID\w*|ENTRO|NASCITA|NATO|RIF|RIFERIMENTO|DEL DOC|EXPIR\w*|EXP|BORN|GULTIG|CADUC\w*|PARTENZA|ARRIVO|CHECK-?IN|CHECK-?OUT|INGRESSO|ENTRATA|RITIRO|CONSEGNA|RESTITUZIONE|DELIVERY|RETURN)\b/;

/**
 * The day of the purchase: within the last 2 years, at most tomorrow (clocks of tills are off), and
 * null when the receipt shows different days and none of them stands out.
 */
export function findDate(texts: readonly string[], today: string, monthFirst: boolean): string | null {
  const from = shift(today, -2, 0);
  const until = shift(today, 0, 1);
  const days = texts.flatMap((text) => {
    const other = OTHER_DATES.test(plain(text));
    const timed = /(?<!\d)\d{1,2}[:.]\d{2}(?::\d{2})?(?![\d.,/-])/.test(text.replace(NUMBERS, ' '));
    return findDates(text).flatMap((found) => {
      const value = monthFirst ? (found.monthFirst ?? found.date) : found.date;
      return value !== null && value >= from && value <= until ? [{ value, other, timed }] : [];
    });
  });
  for (const group of [
    days.filter(({ other, timed }) => timed && !other),
    days.filter(({ other }) => !other),
    days,
  ]) {
    const values = new Set(group.map(({ value }) => value));
    if (values.size === 1) return [...values][0]!;
    if (values.size > 1) return null;
  }
  return null;
}

function shift(date: string, years: number, days: number): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y + years, m - 1, d + days)).toISOString().slice(0, 10);
}
