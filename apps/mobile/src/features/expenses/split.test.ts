import { MAX_CENTS, sumCents } from '@/features/money';

import {
  FULL_PERCENT,
  buildCreateExpenseRequest,
  computeSplit,
  equalShares,
  formatPercentage,
  formatPercentageForInput,
  parsePercentage,
  percentageShares,
  type Share,
  type SplitResult,
} from './split';

const cents = (shares: Share[]) => shares.map((share) => share.cents);

function sharesOf(result: SplitResult): Share[] {
  if (!result.ok) throw new Error(`Expected a split, got ${JSON.stringify(result.problem)}`);
  return result.shares;
}

/** A small deterministic random generator, so failures can be reproduced. */
function random(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % max;
  };
}

describe('equalShares', () => {
  it('splits evenly when it can', () => {
    expect(cents(equalShares(1200, [1, 2, 3, 4]))).toEqual([300, 300, 300, 300]);
    expect(cents(equalShares(1000, [7]))).toEqual([1000]);
  });

  it('gives the extra cents to the payer first, then in order', () => {
    expect(equalShares(1000, [1, 2, 3], 2)).toEqual([
      { userId: 1, cents: 333 },
      { userId: 2, cents: 334 },
      { userId: 3, cents: 333 },
    ]);
    expect(equalShares(1001, [1, 2, 3], 3)).toEqual([
      { userId: 1, cents: 334 },
      { userId: 2, cents: 333 },
      { userId: 3, cents: 334 },
    ]);
  });

  it('hands out extra cents in order when the payer does not take part', () => {
    expect(cents(equalShares(1001, [1, 2, 3], 99))).toEqual([334, 334, 333]);
    expect(cents(equalShares(1001, [1, 2, 3]))).toEqual([334, 334, 333]);
  });

  it('can leave people at zero when there are fewer cents than people', () => {
    expect(cents(equalShares(2, [1, 2, 3, 4]))).toEqual([1, 1, 0, 0]);
    expect(cents(equalShares(1, [1, 2, 3], 3))).toEqual([0, 0, 1]);
  });

  it('returns nothing for nobody', () => {
    expect(equalShares(1000, [])).toEqual([]);
  });

  it('always adds up, differs by at most a cent, for many totals and group sizes', () => {
    for (const total of [1, 2, 3, 7, 10, 99, 100, 101, 999, 1000, 12345, 99999, 1_000_001, MAX_CENTS]) {
      for (let count = 1; count <= 25; count++) {
        const ids = Array.from({ length: count }, (_, i) => i + 1);
        const shares = cents(equalShares(total, ids, ids[count - 1]));
        expect(sumCents(shares)).toBe(total);
        expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('percentageShares', () => {
  const entries = (...basisPoints: number[]) => basisPoints.map((bp, i) => ({ userId: i + 1, basisPoints: bp }));

  it('splits exactly when the percentages divide the total', () => {
    expect(cents(percentageShares(10000, entries(5000, 2500, 2500)))).toEqual([5000, 2500, 2500]);
    expect(cents(percentageShares(1000, entries(10000)))).toEqual([1000]);
  });

  it('gives leftover cents to the largest remainders', () => {
    // 10.00 at 33.33 / 33.33 / 33.34: 333.3, 333.3, 333.4 -> 333, 333, 334
    expect(cents(percentageShares(1000, entries(3333, 3333, 3334)))).toEqual([333, 333, 334]);
    // 0.10 at 15 / 15 / 70: 1.5, 1.5, 7 -> one extra cent, to the first of the tie
    expect(cents(percentageShares(10, entries(1500, 1500, 7000)))).toEqual([2, 1, 7]);
    // 1.00 at 12.5% x 8: 12.5 each -> 4 people get 13, 4 get 12
    expect(cents(percentageShares(100, entries(...Array(8).fill(1250))))).toEqual([13, 13, 13, 13, 12, 12, 12, 12]);
  });

  it('never gives cents to someone at 0%', () => {
    expect(cents(percentageShares(1, entries(0, 5000, 5000)))).toEqual([0, 1, 0]);
    expect(cents(percentageShares(999, entries(0, 0, 10000, 0)))).toEqual([0, 0, 999, 0]);
  });

  it('rejects percentages that do not add up to 100%', () => {
    expect(() => percentageShares(1000, entries(3333, 3333, 3333))).toThrow(RangeError);
    expect(() => percentageShares(1000, entries(6000, 6000))).toThrow(RangeError);
    expect(() => percentageShares(1000, [])).toThrow(RangeError);
  });

  it('rejects negative or fractional input', () => {
    expect(() => percentageShares(1000, entries(11000, -1000))).toThrow(RangeError);
    expect(() => percentageShares(1000, entries(5000.5, 4999.5))).toThrow(RangeError);
    expect(() => percentageShares(10.5, entries(10000))).toThrow(RangeError);
    expect(() => percentageShares(-100, entries(10000))).toThrow(RangeError);
  });

  it('always adds up for random totals and percentages', () => {
    const next = random(42);
    for (let run = 0; run < 2000; run++) {
      const count = 1 + next(30);
      // Random cut points of 0..10000 give percentages that add up to exactly 100%.
      const cuts = Array.from({ length: count - 1 }, () => next(FULL_PERCENT + 1)).sort((a, b) => a - b);
      const bounds = [0, ...cuts, FULL_PERCENT];
      const bps = bounds.slice(1).map((bound, i) => bound - bounds[i]!);
      const total = 1 + next(run % 10 === 0 ? MAX_CENTS : 100_000);
      const shares = cents(percentageShares(total, entries(...bps)));
      expect(sumCents(shares)).toBe(total);
      shares.forEach((share, i) => {
        const exact = (total * bps[i]!) / FULL_PERCENT;
        // Each share is its exact value rounded down or up, never further off.
        expect(share).toBeGreaterThanOrEqual(Math.floor(exact));
        expect(share).toBeLessThanOrEqual(Math.ceil(exact));
      });
    }
  });
});

describe('computeSplit', () => {
  describe('problems', () => {
    it('needs a positive total', () => {
      for (const total of [null, 0, -500, 12.5]) {
        expect(computeSplit({ mode: 'equal', total, participantIds: [1, 2] })).toEqual({
          ok: false,
          problem: { code: 'no_total' },
        });
      }
    });

    it('needs at least one participant', () => {
      for (const mode of ['equal', 'amounts', 'percentages'] as const) {
        expect(computeSplit({ mode, total: 1000, participantIds: [] })).toEqual({
          ok: false,
          problem: { code: 'no_participants' },
        });
      }
    });

    it('lists the fields that cannot be read', () => {
      expect(
        computeSplit({ mode: 'amounts', total: 1000, participantIds: [1, 2, 3], amounts: { 1: null, 2: 500, 3: null } }),
      ).toEqual({ ok: false, problem: { code: 'invalid_entries', userIds: [1, 3] } });
      expect(
        computeSplit({ mode: 'percentages', total: 1000, participantIds: [1, 2], percentages: { 2: null } }),
      ).toEqual({ ok: false, problem: { code: 'invalid_entries', userIds: [2] } });
    });

    it('treats negative or fractional values as unreadable', () => {
      expect(
        computeSplit({ mode: 'amounts', total: 1000, participantIds: [1, 2], amounts: { 1: -500, 2: 1500 } }),
      ).toEqual({ ok: false, problem: { code: 'invalid_entries', userIds: [1] } });
      expect(
        computeSplit({ mode: 'amounts', total: 1000, participantIds: [1, 2], amounts: { 1: 499.5, 2: 500.5 } }),
      ).toEqual({ ok: false, problem: { code: 'invalid_entries', userIds: [1, 2] } });
    });

    it('reports how far custom amounts are off', () => {
      expect(
        computeSplit({ mode: 'amounts', total: 1000, participantIds: [1, 2], amounts: { 1: 300, 2: 450 } }),
      ).toEqual({ ok: false, problem: { code: 'amounts_mismatch', difference: -250 } });
      expect(
        computeSplit({ mode: 'amounts', total: 1000, participantIds: [1, 2], amounts: { 1: 700, 2: 400 } }),
      ).toEqual({ ok: false, problem: { code: 'amounts_mismatch', difference: 100 } });
      // Empty fields count as zero.
      expect(computeSplit({ mode: 'amounts', total: 1000, participantIds: [1, 2] })).toEqual({
        ok: false,
        problem: { code: 'amounts_mismatch', difference: -1000 },
      });
    });

    it('reports how far percentages are off', () => {
      expect(
        computeSplit({
          mode: 'percentages',
          total: 1000,
          participantIds: [1, 2, 3],
          percentages: { 1: 3333, 2: 3333, 3: 3333 },
        }),
      ).toEqual({ ok: false, problem: { code: 'percentages_mismatch', difference: -1 } });
      expect(
        computeSplit({ mode: 'percentages', total: 1000, participantIds: [1, 2], percentages: { 1: 6000, 2: 6000 } }),
      ).toEqual({ ok: false, problem: { code: 'percentages_mismatch', difference: 2000 } });
    });

    it('ignores values typed for people who are no longer selected', () => {
      expect(
        computeSplit({ mode: 'amounts', total: 1000, participantIds: [1], amounts: { 1: 1000, 2: null, 3: 999 } }),
      ).toEqual({ ok: true, shares: [{ userId: 1, cents: 1000 }] });
    });
  });

  it('splits equally with the payer taking the extra cents', () => {
    expect(sharesOf(computeSplit({ mode: 'equal', total: 1000, participantIds: [1, 2, 3], payerId: 3 }))).toEqual([
      { userId: 1, cents: 333 },
      { userId: 2, cents: 333 },
      { userId: 3, cents: 334 },
    ]);
  });

  it('ignores duplicate participants', () => {
    expect(cents(sharesOf(computeSplit({ mode: 'equal', total: 1000, participantIds: [1, 2, 2, 1] })))).toEqual([500, 500]);
  });

  it('uses custom amounts as they are when they add up', () => {
    expect(
      sharesOf(
        computeSplit({ mode: 'amounts', total: 1000, participantIds: [1, 2, 3], amounts: { 1: 100, 2: 900, 3: undefined } }),
      ),
    ).toEqual([
      { userId: 1, cents: 100 },
      { userId: 2, cents: 900 },
      { userId: 3, cents: 0 },
    ]);
  });

  it('splits by percentages exactly', () => {
    expect(
      cents(
        sharesOf(
          computeSplit({
            mode: 'percentages',
            total: 1001,
            participantIds: [1, 2, 3],
            percentages: { 1: 3333, 2: 3333, 3: 3334 },
          }),
        ),
      ),
      // 333.6333 / 333.6333 / 333.7334: two leftover cents, to the largest remainder (3), then the
      // earlier of the tie (1).
    ).toEqual([334, 333, 334]);
  });

  it('handles many participants', () => {
    const ids = Array.from({ length: 200 }, (_, i) => i + 1);
    const equal = cents(sharesOf(computeSplit({ mode: 'equal', total: 12345, participantIds: ids })));
    expect(equal).toHaveLength(200);
    expect(sumCents(equal)).toBe(12345);

    const percentages = Object.fromEntries(ids.map((id) => [id, 50]));
    const byPercent = cents(sharesOf(computeSplit({ mode: 'percentages', total: 12345, participantIds: ids, percentages })));
    expect(sumCents(byPercent)).toBe(12345);
  });
});

describe('parsePercentage', () => {
  it.each([
    ['50', 5000],
    ['33,33', 3333],
    ['33.33', 3333],
    ['33,3', 3330],
    ['12,5 %', 1250],
    ['12.5%', 1250],
    [',5', 50],
    ['7,', 700],
    ['0', 0],
    ['100', 10000],
    ['100,00', 10000],
    ['05', 500],
  ])('%p -> %p', (input, expected) => {
    expect(parsePercentage(input)).toBe(expected);
  });

  it.each([[''], [' '], [','], ['%'], ['100,01'], ['101'], ['1000'], ['-5'], ['33,333'], ['1.000'], ['abc'], ['5e1']])(
    '%p -> null',
    (input) => {
      expect(parsePercentage(input)).toBeNull();
    },
  );
});

describe('formatPercentageForInput', () => {
  it('drops unneeded decimals and round-trips', () => {
    expect(formatPercentageForInput(5000)).toBe('50');
    expect(formatPercentageForInput(3333)).toBe('33,33');
    expect(formatPercentageForInput(1250, '.')).toBe('12.5');
    expect(formatPercentageForInput(5)).toBe('0,05');
    for (const bp of [0, 1, 10, 99, 1250, 3333, 9999, 10000]) {
      expect(parsePercentage(formatPercentageForInput(bp))).toBe(bp);
      expect(parsePercentage(formatPercentageForInput(bp, '.'))).toBe(bp);
    }
  });
});

describe('formatPercentage', () => {
  it('formats for the locale', () => {
    expect(formatPercentage(3333, 'en-US')).toBe('33.33%');
    expect(formatPercentage(5000, 'en-US')).toBe('50%');
    expect(formatPercentage(1250, 'de-DE').replace(/\s/g, ' ')).toBe('12,5 %');
  });
});

describe('buildCreateExpenseRequest', () => {
  const base = {
    description: '  Dinner  ',
    total: 1000,
    payerId: 1,
    groupId: 7,
    clientId: '7b0c2d1e-1f0a-4c4a-9a43-3d3bfa1d6a10',
  };

  it('converts to euros, trims and leaves out zero shares', () => {
    expect(
      buildCreateExpenseRequest({
        ...base,
        category: 'food',
        shares: [
          { userId: 1, cents: 333 },
          { userId: 2, cents: 667 },
          { userId: 3, cents: 0 },
        ],
      }),
    ).toEqual({
      description: 'Dinner',
      amount: 10,
      paidByUserId: 1,
      groupId: 7,
      splits: [
        { userId: 1, amount: 3.33 },
        { userId: 2, amount: 6.67 },
      ],
      category: 'food',
      clientId: base.clientId,
    });
  });

  it('sends no category when there is none', () => {
    const request = buildCreateExpenseRequest({ ...base, category: null, shares: [{ userId: 1, cents: 1000 }] });
    expect(request).not.toHaveProperty('category');
  });

  it('keeps the euro amounts adding up to the total', () => {
    const shares = equalShares(1999, [1, 2, 3, 4, 5, 6, 7]);
    const request = buildCreateExpenseRequest({ ...base, total: 1999, shares });
    const sum = request.splits.reduce((acc, split) => acc + Math.round(split.amount * 100), 0);
    expect(sum).toBe(1999);
    expect(request.amount).toBe(19.99);
  });

  it('refuses shares that do not add up', () => {
    expect(() => buildCreateExpenseRequest({ ...base, shares: [{ userId: 1, cents: 999 }] })).toThrow(RangeError);
  });

  it('sends only friendId for an expense with a friend', () => {
    const { groupId: _groupId, ...rest } = base;
    const request = buildCreateExpenseRequest({
      ...rest,
      friendId: 8,
      shares: [
        { userId: 1, cents: 500 },
        { userId: 8, cents: 500 },
      ],
    });
    expect(request).toMatchObject({ friendId: 8, paidByUserId: 1, amount: 10 });
    expect(request).not.toHaveProperty('groupId');
    expect(request.splits).toEqual([
      { userId: 1, amount: 5 },
      { userId: 8, amount: 5 },
    ]);
  });
});
