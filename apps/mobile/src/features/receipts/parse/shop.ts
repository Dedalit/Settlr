import type { ExpenseCategory } from '@settlr/api-types';

import { rowAmounts } from './amounts';
import { findDates } from './dates';
import { rowKind } from './labels';
import { type Row, median } from './rows';
import { CATEGORY_WORDS, SHOPS, type Shop } from './shops';
import { corrected, dictionaryOf, hasAny, hasPhrase, plain, wordsOf } from './text';

/** As long as the API and the form accept comfortably. */
const MAX_DESCRIPTION = 80;
/** The name is printed above the items, in one of the first rows. */
const TOP_ROWS = 10;

const LEGAL_FORM =
  /[\s,]*(?<![\p{L}\d])(?:S\.?\s?R\.?\s?L\.?S?|S\.?\s?P\.?\s?A|S\.?\s?N\.?\s?C|S\.?\s?A\.?\s?S|S\.?C\.?A\.?R\.?L|SOC\.?\s?COOP\.?(?:\s?A\s?R\.?\s?L)?|S\.A|S\.L|SARL|GMBH(?:\s?&\s?CO\.?\s?KG)?|LTD|LIMITED|LLC|INC|PLC|UNIPERSONALE)\.?(?![\p{L}\d]).*$/iu;

/** Rows that never hold the shop's name, by their words. */
const NOT_A_NAME = [
  'DOCUMENTO', 'COMMERCIALE', 'VENDITA O PRESTAZIONE', 'PRESTAZIONE', 'SCONTRINO', 'RICEVUTA', 'FATTURA', 'PRECONTO', 'PREVENTIVO', 'NON FISCALE',
  'INVOICE', 'RECEIPT', 'RECHNUNG', 'QUITTUNG', 'KASSENBON', 'KASSENBELEG', 'FACTURA', 'FACTURE', 'TICKET', 'RECU', 'COPIA', 'CUSTOMER COPY', 'MERCHANT COPY',
  'BENVENUTI', 'BENVENUTO', 'WELCOME', 'WILLKOMMEN', 'BIENVENUE', 'BIENVENIDOS', 'GRAZIE', 'ARRIVEDERCI', 'THANK YOU', 'THANKS', 'DANKE', 'MERCI', 'GRACIAS',
  'ORDINE', 'ORDER', 'TAVOLO', 'DESCRIZIONE', 'PREZZO', 'CASSA', 'CASSIERE', 'OPERATORE', 'SERVER', 'CASHIER', 'COPERTI', 'DATA', 'DATE', 'DATUM',
  'ACQUISTO', 'TRANSAZIONE', 'PAGAMENTO', 'PAGOBANCOMAT', 'BANCOMAT', 'NEXI', 'SUMUP', 'BANCA', 'BANK', 'VISA', 'MASTERCARD', 'CONTACTLESS', 'POS', 'TERMINAL',
  'P IVA', 'PIVA', 'PI', 'PARTITA IVA', 'CF', 'COD FISC', 'CODICE FISCALE', 'IVA', 'VAT', 'SIRET', 'CIF', 'NIF', 'UID', 'UST', 'STEUER', 'REA', 'CAP SOC', 'SPETT LE', 'SPETT',
  'TEL', 'TELEFONO', 'PHONE', 'FAX', 'CELL', 'WWW', 'HTTP', 'HTTPS', 'EMAIL', 'E MAIL', 'ORARIO', 'APERTO', 'SEDE', 'SEDE LEGALE', 'PUNTO VENDITA', 'NEGOZIO', 'RT', 'REP', 'REPARTO', 'SALE', 'PREPAID',
];

const STREET_FIRST =
  /^\W*(?:VIA|VIALE|V\.?LE|PIAZZA|P\.?ZZA|PIAZZALE|P\.?LE|CORSO|C\.?SO|LARGO|VICOLO|STRADA|S\.?S|LOC|LOCALITA'?|CONTRADA|C\.?DA|LUNGOMARE|RUE|AVENUE|BOULEVARD|QUAI|PLACE|CALLE|C\/|AVENIDA|AVDA|PLAZA|PASEO)(?![A-Z])/;
const STREET_AND_NUMBER =
  /(?:STREET|ST|ROAD|RD|AVE|AVENUE|LANE|SQUARE|STR|STRASSE|PLATZ|GASSE|WEG|ALLEE|QUAI|RUE|VIA|VIALE|CORSO|PIAZZA|PLAZA|KM)\b\.?.*\d|\d+[,\s]+(?:\w+\s){0,3}(?:STREET|ST|ROAD|RD|AVE|AVENUE|LANE|SQUARE|RUE|QUAI)\b/;

const PLACES = dictionaryOf(CATEGORY_WORDS.flatMap(({ name, anywhere }) => [...name, ...anywhere]));
const OTHER_WORDS = dictionaryOf(NOT_A_NAME);
const placeWords = (text: string) => corrected(wordsOf(text), PLACES);

export interface FoundShop {
  description: string | null;
  category: ExpenseCategory | null;
}

/** Who the money went to, and what kind of place that is. */
export function findShop(rows: readonly Row[]): FoundShop {
  const top = topRows(rows);
  const chain = findChain(top);
  if (chain) return { description: chain.name, category: chain.category };
  return { description: findName(top), category: findCategory(top, rows) };
}

/** The rows above the first price. */
function topRows(rows: readonly Row[]): Row[] {
  const end = rows.findIndex((row) => rowAmounts(row).length > 0 || ['total', 'subtotal'].includes(rowKind(row.text)));
  return rows.slice(0, Math.min(TOP_ROWS, end === -1 ? rows.length : end));
}

function findChain(top: readonly Row[]): Shop | null {
  for (const row of top) {
    const words = wordsOf(row.text);
    const line = wordsOf(row.text.replace(LEGAL_FORM, '')).join(' ');
    const found = SHOPS.find(({ name, also = [], alone }) => {
      const own = wordsOf(name).join(' ');
      return (alone ? line === own : hasPhrase(words, own)) || also.some((other) => hasPhrase(words, wordsOf(other).join(' ')));
    });
    if (found) return found;
  }
  return null;
}

function findName(top: readonly Row[]): string | null {
  const usual = median(top.map((row) => row.height)) || 1;
  const names = top.flatMap((row, index) => {
    if (!isName(row)) return [];
    const legal = LEGAL_FORM.test(row.text) || /^\W*(?:DI|D\.)\s/i.test(row.text) || /&\s?C\.?(?:\s|$)/i.test(row.text);
    // The first row, unless a later one is clearly larger.
    const size = row.height / usual;
    const unsure = confidence(row) < 0.7 && !isKindOfPlace(row.text);
    const score = (size > 1.2 ? size : 1) - index * 0.08 - (legal ? 0.5 : 0) - (unsure ? 0.5 : 0);
    return [{ row, index, score }];
  });
  if (names.length === 0) return null;
  const best = names.reduce((a, b) => (b.score > a.score ? b : a));

  // "TRATTORIA" over "DA GINO": one name in two rows.
  let text = best.row.text;
  const alike = (other: Row | undefined) =>
    other !== undefined && isName(other) && Math.abs(other.height - best.row.height) < best.row.height * 0.35 && !LEGAL_FORM.test(other.text);
  const [before, after] = [top[best.index - 1], top[best.index + 1]];
  if (isKindOfPlace(text) && alike(after)) text = `${text} ${after!.text}`;
  else if (before && isKindOfPlace(before.text) && alike(before)) text = `${before.text} ${text}`;
  return tidyName(text);
}

function confidence(row: Row): number {
  return Math.min(...row.pieces.map((piece) => piece.confidence));
}

function isName(row: Row): boolean {
  const { text } = row;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const numbers = text.match(/\d/g)?.length ?? 0;
  if (letters < 3 || numbers > 4 || letters < text.replace(/[\s\d]/g, '').length * 0.7 || confidence(row) < 0.45) return false;
  // Latin letters only: anything else is a logo the reader tried to spell.
  if (/[^\p{Script=Latin}\p{Script=Common}]/u.test(text)) return false;
  const upper = plain(text);
  if (STREET_FIRST.test(upper) || STREET_AND_NUMBER.test(upper) || /\b\d{5}\b|@|\.(?:IT|COM|EU|NET|DE|FR|ES)\b/.test(upper)) return false;
  if (/^\W*(?:TABLE|TISCH|MESA)\W{0,3}(?:NR?\W{0,2})?\d|^\W*NEXI/.test(upper)) return false;
  return findDates(text).length === 0 && !hasAny(corrected(wordsOf(text), OTHER_WORDS), NOT_A_NAME);
}

/** Only says what it is, not how it's called. */
function isKindOfPlace(text: string): boolean {
  const line = placeWords(text).join(' ');
  return CATEGORY_WORDS.some(({ name }) => name.includes(line));
}

const SMALL_WORDS = new Set([
  'a', 'al', 'ai', 'alla', 'alle', 'allo', 'and', 'con', 'da', 'dal', 'dalla', 'de', 'degli', 'dei', 'del', 'dell', 'della', 'delle', 'der', 'des', 'di', 'du', 'e',
  'ed', 'el', 'et', 'i', 'il', 'im', 'in', 'l', 'la', 'le', 'lo', 'los', 'las', 'of', 'the', 'und', 'von', 'y', 'zu', 'zum', 'zur',
]);

/** "TRATTORIA DA GINO S.R.L. ***" is "Trattoria da Gino". Names in mixed case stay as printed. */
export function tidyName(text: string): string | null {
  const name = text
    .replace(LEGAL_FORM, '')
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\d]+|[^\p{L}\d.!)]+$/gu, '')
    .replace(/(?<=\p{L}{3})\.$/u, '')
    .trim();
  if ((name.match(/\p{L}/gu)?.length ?? 0) < 3) return null;
  const shouting = name === name.toUpperCase();
  const tidy = shouting
    ? name.toLowerCase().replace(/[\p{L}\d]+/gu, (word, index: number) => {
        const afterApostrophe = /['’]/.test(name.charAt(index - 1));
        // "JOE'S", but "DALL'ORSO" and "L'ANGOLO".
        if (afterApostrophe && word.length === 1) return word;
        if (index > 0 && SMALL_WORDS.has(word)) return word;
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
    : name;
  return tidy.length <= MAX_DESCRIPTION ? tidy : `${tidy.slice(0, MAX_DESCRIPTION - 1).trimEnd()}…`;
}

function findCategory(top: readonly Row[], rows: readonly Row[]): ExpenseCategory | null {
  const unlikely = ['VIA', 'PIAZZA', 'GEG'];
  for (const row of top) {
    const words = placeWords(row.text);
    if (unlikely.includes(words[0] ?? '')) continue;
    const found = CATEGORY_WORDS.find(({ name }) => hasAny(words, name));
    if (found) return found.category;
  }
  if (rows.some((row) => /^\W*(?:TABLE|MESA|TAV)\W{0,3}(?:N\W{0,2})?\d/.test(plain(row.text)))) return 'food';
  const all = rows.map((row) => placeWords(row.text));
  return CATEGORY_WORDS.find(({ anywhere }) => all.some((words) => hasAny(words, anywhere)))?.category ?? null;
}
