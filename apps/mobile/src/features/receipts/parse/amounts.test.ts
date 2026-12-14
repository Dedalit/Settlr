import { amountsIn, cutOffAmount, repairedAmounts } from './amounts';
import type { Row } from './rows';

const row = (text: string): Row => ({
  pieces: [{ text, confidence: 0.9, left: 0, right: 1, height: 1 }],
  text,
  height: 1,
  certain: true,
});
const cents = (text: string) => amountsIn(text).map((amount) => amount.cents);

it.each([
  ['12,50', [1250]],
  ['12.50', [1250]],
  ['1.234,56', [123456]],
  ['1,234.56', [123456]],
  ["1'234.56", [123456]],
  ['1.234.56', [123456]],
  ['1234,56', [123456]],
  ['0,05', [5]],
  ['€ 12,50', [1250]],
  ['€12,50', [1250]],
  ['12,50€', [1250]],
  ['12,50 EUR', [1250]],
  ['EUR 12,50', [1250]],
  ['$14.50', [1450]],
  ['12, 50', [1250]],
  ['12 ,50', [1250]],
  ['1,39 B', [139]],
  ['99.999,99', [9999999]],
  ['100.000,00', [10000000]],
])('%p is %p', (text, expected) => {
  expect(cents(text)).toEqual(expected);
});

it.each([['-1,00'], ['- 1,00'], ['€ -1,00'], ['-€1,00'], ['1,00-'], ['−1,00'], ['–1,00'], ['(1,00)'], ['($1.00)']])('%p is taken off', (text) => {
  expect(cents(text)).toEqual([-100]);
});

it.each([
  [''], ['12'], ['1.482'], ['12,5'], ['1,759'], ['10%'], ['10,00%'], ['22,00 %'], ['05.12.2026'], ['10.12.26'], ['18:42'], ['0412-0087'],
  ['99MEY012345'], ['100.000,01'], ['999.999,00'],
])('%p is not an amount', (text) => {
  expect(cents(text)).toEqual([]);
});

it('finds several on a row', () => {
  expect(cents('21,04  2,41  23,45')).toEqual([2104, 241, 2345]);
});

it('a space between thousands needs confirmation: the first digit can be a misread €', () => {
  expect(amountsIn('1 234,56')).toEqual([{ cents: 123456, confidence: 1, repaired: true }]);
  expect(amountsIn('12,50')).toEqual([{ cents: 1250, confidence: 1, repaired: false }]);
});

it.each([
  ['I2,5O', 1250],
  ['l2,50', 1250],
  ['1S,00', 1500],
  ['B,40', 840],
  ['8,4O', 840],
  ['12 50', 1250],
  ['1234 50 €', 123450],
])('repairs %p to %p', (text, expected) => {
  expect(repairedAmounts(row(text)).map((amount) => [amount.cents, amount.repaired])).toEqual([[expected, true]]);
});

it('keeps the minus when it repairs', () => {
  expect(repairedAmounts(row('-I2,50'))[0]?.cents).toBe(-1250);
});

it.each([['SOLO'], ['N. 12 2026'], ['TAVOLO 4']])("doesn't make an amount of %p", (text) => {
  expect(repairedAmounts(row(text))).toEqual([]);
});

it('knows the start of an amount whose last digit is unreadable', () => {
  expect(cutOffAmount(row('1.249,5₴'))).toBe(124950);
  expect(cutOffAmount(row('12,5'))).toBe(1250);
  expect(cutOffAmount(row('12,50'))).toBeNull();
  expect(cutOffAmount(row('TOTALE'))).toBeNull();
});
