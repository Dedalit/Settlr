import { findDate, findDates } from './dates';

const TODAY = '2026-12-14';
const date = (...texts: string[]) => findDate(texts, TODAY, false);

it.each([
  ['05/12/2026', '2026-12-05'],
  ['5-12-26', '2026-12-05'],
  ['10.12.2026 19:15', '2026-12-10'],
  ['2026-12-05', '2026-12-05'],
  ['5 dicembre 2026', '2026-12-05'],
  ['30 Oct 2026', '2026-10-30'],
  ['13. Sept. 2026', '2026-09-13'],
  ['4 juillet 2026', '2026-07-04'],
  ['17 de mayo de 2026', '2026-05-17'],
  ['October 30, 2026', '2026-10-30'],
  ['DOC. 0412-0087 DEL 05/12/2026', '2026-12-05'],
])('%p is %p', (text, expected) => {
  expect(date(text)).toBe(expected);
});

it.each([['12.50'], ['0412-0087'], ['TEL 051 555 0199'], ['31/02/2026'], ['45/12/2026'], ['1.234,56'], [''], ['3 MARGHERITA 24,00'], ['2 SET 15,00'], ['3 MARGHERITA 24']])('%p has no date', (text) => {
  expect(date(text)).toBeNull();
});

it('has to be in the last 2 years and at most tomorrow', () => {
  expect(date('14/12/2024')).toBe('2024-12-14');
  expect(date('13/12/2024')).toBeNull();
  expect(date('15/12/2026')).toBe('2026-12-15');
  expect(date('16/12/2026')).toBeNull();
});

it('puts the day first, except on receipts from the US', () => {
  expect(findDate(['03/04/2026'], TODAY, false)).toBe('2026-04-03');
  expect(findDate(['03/04/2026'], TODAY, true)).toBe('2026-03-04');
  expect(findDates('11/20/2026')).toEqual([{ date: null, monthFirst: '2026-11-20' }]);
});

it('prefers the one with a time, and skips dates about something else', () => {
  expect(date('01/12/2026', '03/12/2026 18:42')).toBe('2026-12-03');
  expect(date('VALIDO FINO AL 10/12/2026', '01/12/2026')).toBe('2026-12-01');
  expect(date('INGRESSO 05/12/2026 09:14', 'USCITA 06/12/2026 13:02')).toBe('2026-12-06');
});

it('says nothing when two days are just as likely', () => {
  expect(date('01/12/2026', '03/12/2026')).toBeNull();
});
