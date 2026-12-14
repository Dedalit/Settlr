import { findCurrency } from './currency';
import { pageRows } from './rows';
import { type PrintedRow, photoOf } from './test-receipt';

function currency(rows: PrintedRow[], total?: string) {
  const all = pageRows(photoOf(rows));
  return findCurrency(all, all.filter(({ text }) => total !== undefined && text.startsWith(total)));
}

it.each<[string, PrintedRow[]]>([
  ['a sign', [['Total', '€12.50']]],
  ['a code', [['TOTALE EUR', '12,50']]],
  ['the word', [['TOTALE EURO', '12,50']]],
  ['an Italian tax number', ['P.IVA 01234567890', ['TOTALE', '12,50']]],
  ['the name of the Italian document', ['DOCUMENTO COMMERCIALE', ['TOTALE', '12,50']]],
  ['a German tax number', ['UID Nr. DE812706034', ['SUMME', '12,50']]],
])('euros, because of %s', (_, rows) => {
  expect(currency(rows)).toBe('EUR');
});

it.each<[string, PrintedRow[]]>([
  ['GBP', [['TOTAL', '£14.85']]],
  ['CHF', [['Total CHF', '23.40']]],
  ['PLN', [['SUMA', '23,40 zł']]],
  ['USD', [['Total USD', '23.40']]],
  ['CHF', ['MWST-Nr. CHE-116.311.185', ['Total', '23.40']]],
])('%s', (code, rows) => {
  expect(currency(rows)).toBe(code);
});

it('keeps "$" as it is, unless something says which dollar', () => {
  expect(currency([['Total', '$23.50']])).toBe('$');
  expect(currency([['Total', '$23.50'], 'All prices in CAD'])).toBe('CAD');
});

it('takes the one next to the total when there are two', () => {
  expect(currency([['Total CHF', '23.40'], ['EUR', '25.10']], 'Total')).toBe('CHF');
  expect(currency(['P.IVA 01234567890', ['TOTALE EUR', '23,40'], ['USD', '25.10']], 'TOTALE')).toBe('EUR');
});

it('a "$" on a receipt in euros is a misread "€"', () => {
  expect(currency(['VAT IE1234567X', ['Total', '$23.50']], 'Total')).toBe('EUR');
});

it('is unknown when nothing says so, and words are not currencies', () => {
  expect(currency([['TOTAL', '12.50']])).toBeNull();
  expect(currency(['THANK YOU ALL, TRY OUR CAKES', ['TOTAL', '12.50']])).toBeNull();
});
