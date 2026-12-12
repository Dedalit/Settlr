import {
  EMPTY_DRAFT,
  type ReceiptPrefill,
  applyPrefill,
  describeFields,
  localDay,
  noteText,
  prefillConflicts,
  toPrefill,
} from './prefill';
import type { ReceiptScanResponse, ScannedReceipt } from './scan-types';

const TODAY = '2026-12-11';

function scan(receipt: Partial<ScannedReceipt> = {}, warnings: string[] = [], pages = 1) {
  const response: ReceiptScanResponse = {
    success: true,
    receipt: {
      description: 'Trattoria Roma',
      total: 42.5,
      currency: 'EUR',
      date: TODAY,
      category: 'food',
      ...receipt,
    },
    warnings,
  };
  return toPrefill(response, pages, TODAY);
}

describe('toPrefill', () => {
  it('fills in description, amount in cents and category', () => {
    expect(scan()).toEqual({ description: 'Trattoria Roma', total: 4250, category: 'food', notes: [] });
  });

  it('turns euros into cents exactly', () => {
    expect(scan({ total: 1.1 })?.total).toBe(110);
    expect(scan({ total: 0.29 })?.total).toBe(29);
    expect(scan({ total: 100_000 })?.total).toBe(10_000_000);
  });

  it('leaves out what could not be read', () => {
    expect(scan({ description: null, category: null })).toMatchObject({ description: null, total: 4250, category: null });
    expect(scan({ total: null }, ['total_missing'])).toMatchObject({ total: null, notes: [{ kind: 'total-missing' }] });
  });

  it('never fills in an amount that is not in euros', () => {
    expect(scan({ total: 23.5, currency: 'USD' }, ['currency_not_eur'])).toMatchObject({
      description: 'Trattoria Roma',
      total: null,
      notes: [{ kind: 'not-euros', currency: 'USD', total: 23.5 }],
    });
    // The currency alone is enough, and so is the warning alone.
    expect(scan({ currency: 'usd' })).toMatchObject({ total: null, notes: [{ kind: 'not-euros', currency: 'USD' }] });
    expect(scan({ currency: null }, ['currency_not_eur'])).toMatchObject({
      total: null,
      notes: [{ kind: 'not-euros', currency: null }],
    });
  });

  it('asks to check the currency when the receipt shows none', () => {
    expect(scan({ currency: null })).toMatchObject({ total: 4250, notes: [{ kind: 'currency-unknown' }] });
  });

  it('mentions pages that were not read and dates that are not used', () => {
    expect(scan({}, [], 3)?.notes).toEqual([{ kind: 'extra-pages', pages: 3 }]);
    expect(scan({ date: '2026-12-03' })?.notes).toEqual([{ kind: 'other-date', date: '2026-12-03' }]);
    expect(scan({ date: null }, ['date_ignored'])?.notes).toEqual([{ kind: 'date-ignored' }]);
    expect(scan({ date: null })?.notes).toEqual([]);
  });

  it('ignores warnings and categories it does not know', () => {
    expect(scan({ category: 'pets' as never }, ['something_new'])).toEqual({
      description: 'Trattoria Roma',
      total: 4250,
      category: null,
      notes: [],
    });
  });

  it.each([0, -5, Number.NaN, '12', 1e12])('does not use %p as an amount', (total) => {
    expect(scan({ total: total as number })).toMatchObject({ total: null, notes: [{ kind: 'total-missing' }] });
  });

  it('is null for an answer without a receipt', () => {
    expect(toPrefill(undefined as never, 1, TODAY)).toBeNull();
    expect(toPrefill({ success: true } as never, 1, TODAY)).toBeNull();
    expect(toPrefill({ success: true, receipt: 'x', warnings: [] } as never, 1, TODAY)).toBeNull();
  });
});

describe('putting it in the form', () => {
  const receipt: ReceiptPrefill = { description: 'Trattoria Roma', total: 4250, category: 'food', notes: [] };
  const typed = { ...EMPTY_DRAFT, description: 'Dinner', total: 3000, category: 'other' };

  it('fills in an empty form without asking', () => {
    expect(prefillConflicts(EMPTY_DRAFT, null, receipt)).toEqual([]);
    expect(applyPrefill(EMPTY_DRAFT, null, receipt, false)).toEqual({
      description: 'Trattoria Roma',
      total: 4250,
      unreadableTotal: false,
      category: 'food',
    });
  });

  it('asks about what was typed, and only about that', () => {
    expect(prefillConflicts(typed, null, receipt)).toEqual(['description', 'total', 'category']);
    expect(prefillConflicts({ ...EMPTY_DRAFT, total: 3000 }, null, receipt)).toEqual(['total']);
    // The same value, or nothing to put there, is no conflict.
    expect(prefillConflicts({ ...EMPTY_DRAFT, description: ' Trattoria Roma ' }, null, receipt)).toEqual([]);
    expect(prefillConflicts(typed, null, { ...receipt, total: null, category: null })).toEqual(['description']);
  });

  it('keeps or replaces what was typed', () => {
    const draft = { ...EMPTY_DRAFT, total: 3000 };
    expect(applyPrefill(draft, null, receipt, false)).toEqual({
      description: 'Trattoria Roma',
      total: 3000,
      unreadableTotal: false,
      category: 'food',
    });
    expect(applyPrefill(draft, null, receipt, true).total).toBe(4250);
  });

  it('asks before replacing an amount that cannot be read (yet)', () => {
    const draft = { ...EMPTY_DRAFT, unreadableTotal: true };
    expect(prefillConflicts(draft, null, receipt)).toEqual(['total']);
    expect(applyPrefill(draft, null, receipt, false)).toMatchObject({ total: null, unreadableTotal: true });
    expect(applyPrefill(draft, null, receipt, true)).toMatchObject({ total: 4250, unreadableTotal: false });
    // A receipt in dollars has no amount to put there: nothing to ask, and the text stays.
    const dollars = { ...receipt, total: null };
    expect(prefillConflicts(draft, null, dollars)).toEqual([]);
    expect(applyPrefill(draft, null, dollars, false)).toMatchObject({ total: null, unreadableTotal: true });
  });

  it('never empties what was typed', () => {
    const empty: ReceiptPrefill = { description: null, total: null, category: null, notes: [] };
    expect(applyPrefill(typed, null, empty, true)).toEqual(typed);
  });

  it('replaces what an earlier receipt filled in, also with nothing', () => {
    const draft = applyPrefill(EMPTY_DRAFT, null, receipt, false);
    const dollars: ReceiptPrefill = { description: 'Diner', total: null, category: null, notes: [] };
    expect(prefillConflicts(draft, receipt, dollars)).toEqual([]);
    expect(applyPrefill(draft, receipt, dollars, false)).toEqual({ ...EMPTY_DRAFT, description: 'Diner' });
    // But not when it was edited since.
    const edited = { ...draft, total: 5000 };
    expect(applyPrefill(edited, receipt, dollars, false).total).toBe(5000);
    expect(prefillConflicts(edited, receipt, { ...dollars, total: 100 })).toEqual(['total']);
  });

  it('says what the receipt says', () => {
    const format = (cents: number) => `€${(cents / 100).toFixed(2)}`;
    expect(describeFields(receipt, ['description', 'total', 'category'], format)).toBe(
      'Description: Trattoria Roma\nAmount: €42.50\nCategory: Food & drink',
    );
  });
});

describe('noteText', () => {
  it('names the foreign amount with its currency code', () => {
    const text = noteText({ kind: 'not-euros', currency: 'USD', total: 23.5 }, 'en-US').replace(/\u00a0/g, ' ');
    expect(text).toBe('It says USD 23.50. Settlr only handles euros, so enter the amount in euros.');
  });

  it('works without the amount or the currency, and with an odd currency', () => {
    expect(noteText({ kind: 'not-euros', currency: 'GBP', total: null }, 'en-US')).toContain("It's in GBP.");
    expect(noteText({ kind: 'not-euros', currency: null, total: 5 }, 'en-US')).toBe(
      'Settlr only handles euros, so enter the amount in euros.',
    );
    expect(noteText({ kind: 'not-euros', currency: '??', total: 5 }, 'en-US')).toContain('?? 5');
  });

  it('puts every other note in words', () => {
    expect(noteText({ kind: 'total-missing' }, 'en-US')).toContain('Enter the amount yourself');
    expect(noteText({ kind: 'currency-unknown' }, 'en-US')).toContain('Check that the amount is in euros');
    expect(noteText({ kind: 'date-ignored' }, 'en-US')).toContain("today's date");
    expect(noteText({ kind: 'other-date', date: '2026-12-03' }, 'en-GB')).toContain('3 December 2026');
    expect(noteText({ kind: 'extra-pages', pages: 3 }, 'en-US')).toBe('You scanned 3 pages. Only the first one was read.');
  });
});

it('localDay is the day on this device', () => {
  expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
});
