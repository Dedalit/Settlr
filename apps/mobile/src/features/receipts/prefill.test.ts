import type { ParsedReceipt } from './parse/parse-receipt';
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

const TODAY = '2026-12-11';

function prefill(receipt: Partial<ParsedReceipt> = {}) {
  return toPrefill(
    { description: 'Trattoria Roma', total: 4250, currency: 'EUR', date: TODAY, category: 'food', warnings: [], ...receipt },
    TODAY,
  );
}

describe('toPrefill', () => {
  it('fills in description, amount and category', () => {
    expect(prefill()).toEqual({ description: 'Trattoria Roma', total: 4250, category: 'food', notes: [] });
  });

  it('leaves out what was not found, and says what', () => {
    expect(prefill({ description: null, category: null })).toEqual({
      description: null, total: 4250, category: null, notes: [{ kind: 'missing', fields: ['description', 'category'] }],
    });
    expect(prefill({ total: null })?.notes).toEqual([{ kind: 'missing', fields: ['total'] }]);
  });

  it('says why the amount is empty', () => {
    expect(prefill({ total: null, warnings: ['total-unclear'] })?.notes).toEqual([{ kind: 'total-unclear' }]);
    expect(prefill({ total: null, warnings: ['refund'], category: null })?.notes).toEqual([
      { kind: 'refund' },
      { kind: 'missing', fields: ['category'] },
    ]);
  });

  it('never fills in an amount that is not in euros', () => {
    expect(prefill({ total: 2350, currency: 'USD' })).toEqual({
      description: 'Trattoria Roma', total: null, category: 'food', notes: [{ kind: 'not-euros', currency: 'USD', total: 2350 }],
    });
    expect(prefill({ total: null, currency: '$', warnings: ['total-unclear'] })?.notes).toEqual([
      { kind: 'not-euros', currency: '$', total: null },
    ]);
  });

  it('asks to check the currency when the receipt shows none', () => {
    expect(prefill({ currency: null })).toMatchObject({ total: 4250, notes: [{ kind: 'currency-unknown' }] });
    expect(prefill({ currency: null, total: null })?.notes).toEqual([{ kind: 'missing', fields: ['total'] }]);
  });

  it('mentions another day than today', () => {
    expect(prefill({ date: '2026-12-03' })?.notes).toEqual([{ kind: 'other-date', date: '2026-12-03' }]);
    expect(prefill({ date: null })?.notes).toEqual([]);
  });

  it('is null when there is nothing to fill in', () => {
    expect(prefill({ description: null, total: null, category: null })).toBeNull();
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
  const text = (note: Parameters<typeof noteText>[0], locale = 'en-US') => noteText(note, locale).replace(/\u00a0/g, ' ');

  it('names the foreign amount with its currency', () => {
    const rest = 'Settlr only handles euros, so enter the amount in euros.';
    expect(text({ kind: 'not-euros', currency: 'USD', total: 2350 })).toBe(`It says USD 23.50. ${rest}`);
    expect(text({ kind: 'not-euros', currency: '$', total: 2350 })).toBe(`It says $23.50. ${rest}`);
    expect(text({ kind: 'not-euros', currency: 'kr', total: 2350 })).toBe(`It says 23.50 kr. ${rest}`);
    expect(text({ kind: 'not-euros', currency: 'GBP', total: null })).toBe(`It's in GBP. ${rest}`);
  });

  it('says what was not found', () => {
    expect(text({ kind: 'missing', fields: ['total'] })).toBe("Couldn't find the amount. Fill it in yourself.");
    expect(text({ kind: 'missing', fields: ['total', 'category'] })).toBe(
      "Couldn't find the amount or the category. Fill them in yourself.",
    );
    expect(text({ kind: 'missing', fields: ['description', 'total', 'category'] })).toBe(
      "Couldn't find the shop's name, the amount or the category. Fill them in yourself.",
    );
  });

  it('puts every other note in words', () => {
    expect(text({ kind: 'total-unclear' })).toContain('Enter it yourself');
    expect(text({ kind: 'refund' })).toContain('refund');
    expect(text({ kind: 'currency-unknown' })).toContain('Check that the amount is in euros');
    expect(text({ kind: 'other-date', date: '2026-12-03' }, 'en-GB')).toContain('3 December 2026');
  });
});

it('localDay is the day on this device', () => {
  expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
});
