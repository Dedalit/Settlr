import { pageRows } from './rows';
import { type Photo, type PrintedRow, photoOf } from './test-receipt';

const RECEIPT: PrintedRow[] = [
  { text: 'BAR DEL CORSO', size: 1.5 },
  'VIA ROMA 1',
  ['CAFFE', '10%', '1,20'],
  ['CORNETTO ALLA CREMA', '10%', '1,50'],
  ['SPREMUTA DI ARANCE', '10%', '3,50'],
  ['TOTALE COMPLESSIVO', '6,20'],
  ['DI CUI IVA', '0,56'],
  ['PAGAMENTO CONTANTE', '10,00'],
  ['RESTO', '3,80'],
];

const texts = (photo?: Photo) => pageRows(photoOf(RECEIPT, photo)).map(({ text }) => text);
const PRINTED = RECEIPT.map((row) => (typeof row === 'string' ? row : Array.isArray(row) ? row.join('  ') : row.text));

it('puts labels and prices on one row, top to bottom', () => {
  expect(texts()).toEqual(PRINTED);
});

it.each([-12, -7, -3, 2, 5, 9, 14])('follows paper that is turned %p degrees', (tilt) => {
  expect(texts({ tilt })).toEqual(PRINTED);
});

it.each([90, 180, 270])('reads a photo that is turned %p degrees', (tilt) => {
  expect(texts({ tilt })).toEqual(PRINTED);
});

it('follows curled paper', () => {
  expect(texts({ curl: 0.25, tilt: 3 })).toEqual(PRINTED);
  expect(texts({ curl: -0.25, tilt: -4 })).toEqual(PRINTED);
});

it('says so when a price lies between two rows', () => {
  const box = (text: string, x: number, y: number, width: number) => ({
    text,
    confidence: 0.9,
    corners: [x, y, x + width, y, x + width, y + 0.02, x, y + 0.02],
  });
  const rows = pageRows({
    width: 1000,
    height: 1000,
    lines: [box('SUBTOTALE', 0.1, 0.1, 0.2), box('TOTALE', 0.1, 0.122, 0.2), box('12,50', 0.8, 0.111, 0.1)],
  });
  expect(rows.filter(({ certain }) => !certain)).toHaveLength(1);
});

it('ignores pieces without a box, and empty pages', () => {
  expect(pageRows({ width: 10, height: 10, lines: [] })).toEqual([]);
  expect(pageRows({ width: 10, height: 10, lines: [{ text: 'x', confidence: 1, corners: [0.1] }] })).toEqual([]);
});
