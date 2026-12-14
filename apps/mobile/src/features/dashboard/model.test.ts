import type { BalancesSummaryResponse, DashboardResponse } from '@settlr/api-types';

import {
  MAX_CATEGORY_SLICES,
  categoriesSummary,
  mondayFirstWeekday,
  monthName,
  monthsDetails,
  monthsSummary,
  netWording,
  pendingWording,
  percentText,
  toBalancesSummary,
  toCategories,
  toDashboard,
  weekDetails,
  weekSummary,
  weekdayName,
  type DaySpending,
  type MonthTotals,
} from './model';

const format = (cents: number) => `€${(cents / 100).toFixed(2)}`;

function response(overrides: Partial<DashboardResponse> = {}): DashboardResponse {
  return {
    stats: { totalBalance: -618.83, youOwe: 1983.6, owedToYou: 1364.77, pendingSettls: 29 },
    weeklySpending: [
      { name: 'Mon', amount: 80.33 },
      { name: 'Tue', amount: 0 },
      { name: 'Wed', amount: 199.13 },
      { name: 'Thu', amount: 1 },
      { name: 'Fri', amount: 0 },
      { name: 'Sat', amount: 0 },
      { name: 'Sun', amount: 0 },
    ],
    categorySpending: [
      { name: 'Other', value: 609.41 },
      { name: 'Travel', value: 578.95 },
      { name: 'Food', value: 553.31 },
    ],
    monthlyOverview: [
      { name: 'Jul', total: 774.85, settled: 10.37 },
      { name: 'Aug', total: 402.31, settled: 0 },
      { name: 'Sep', total: 542.87, settled: 0 },
      { name: 'Oct', total: 607.15, settled: 0 },
      { name: 'Nov', total: 401.34, settled: 0 },
      { name: 'Dec', total: 2146.75, settled: 0 },
    ],
    recentActivity: [],
    ...overrides,
  };
}

// Thursday 10 December 2026, 15:00 local time.
const THURSDAY = new Date(2026, 11, 10, 15, 0).getTime();

describe('names in the locale', () => {
  it('names weekdays from Monday', () => {
    expect(weekdayName(0, 'en-US', 'short')).toBe('Mon');
    expect(weekdayName(2, 'en-US', 'long')).toBe('Wednesday');
    expect(weekdayName(6, 'en-US', 'long')).toBe('Sunday');
    expect(weekdayName(0, 'it-IT', 'long')).toBe('lunedì');
  });

  it('names months from January', () => {
    expect(monthName(0, 'en-US', 'short')).toBe('Jan');
    expect(monthName(11, 'en-US', 'long')).toBe('December');
    expect(monthName(6, 'it-IT', 'long')).toBe('luglio');
  });

  it('counts weekdays from Monday', () => {
    expect(mondayFirstWeekday(THURSDAY)).toBe(3);
    expect(mondayFirstWeekday(new Date(2026, 11, 13, 23, 0).getTime())).toBe(6);
    expect(mondayFirstWeekday(new Date(2026, 11, 7, 0, 30).getTime())).toBe(0);
  });
});

describe('toDashboard', () => {
  it('converts the totals to cents', () => {
    const { stats } = toDashboard(response(), 'en-US', THURSDAY);
    expect(stats).toEqual({ owedToYou: 136477, youOwe: 198360, net: -61883, pendingShares: 29 });
  });

  it('never shows negative totals', () => {
    const { stats } = toDashboard(
      response({ stats: { totalBalance: 0, youOwe: -0.01, owedToYou: -5, pendingSettls: -1 } }),
      'en-US',
      THURSDAY,
    );
    expect(stats).toEqual({ owedToYou: 0, youOwe: 0, net: 0, pendingShares: 0 });
  });

  it('reads the week by day name, Monday first, and marks today', () => {
    const shuffled = [...response().weeklySpending].reverse();
    const { week } = toDashboard(response({ weeklySpending: shuffled }), 'en-US', THURSDAY);
    expect(week.map((day) => [day.shortLabel, day.cents, day.isToday])).toEqual([
      ['Mon', 8033, false],
      ['Tue', 0, false],
      ['Wed', 19913, false],
      ['Thu', 100, true],
      ['Fri', 0, false],
      ['Sat', 0, false],
      ['Sun', 0, false],
    ]);
    expect(week[2]!.label).toBe('Wednesday');
  });

  it('labels the months in the locale and keeps unknown labels', () => {
    const { months } = toDashboard(
      response({ monthlyOverview: [{ name: 'Dec', total: 1.005, settled: 0.5 }, { name: 'Smarch', total: 1, settled: 0 }] }),
      'it-IT',
      THURSDAY,
    );
    expect(months).toEqual([
      { month: 11, shortLabel: 'dic', label: 'dicembre', total: 101, settled: 50 },
      { month: null, shortLabel: 'Smarch', label: 'Smarch', total: 100, settled: 0 },
    ]);
  });
});

describe('toCategories', () => {
  it('merges old and new names, labels them like the expense form and sorts largest first', () => {
    const categories = toCategories([
      { name: 'Food', value: 10 },
      { name: 'travel', value: 30 },
      { name: 'food', value: 25.5 },
      { name: 'Home', value: 5 },
    ]);
    expect(categories.map(({ key, label, cents }) => [key, label, cents])).toEqual([
      ['food', 'Food & drink', 3550],
      ['travel', 'Travel', 3000],
      ['home', 'Home', 500],
    ]);
    expect(categories.reduce((sum, item) => sum + item.share, 0)).toBeCloseTo(1);
    expect(categories[0]!.share).toBeCloseTo(3550 / 7050);
  });

  it('files empty names under Other and drops zero amounts', () => {
    const categories = toCategories([
      { name: '', value: 2 },
      { name: 'Other', value: 3 },
      { name: 'Rent', value: 0 },
    ]);
    expect(categories.map(({ label, cents }) => [label, cents])).toEqual([['Other', 500]]);
  });

  it('adds up everything past the first slices', () => {
    const rows = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name, index) => ({ name, value: 80 - index * 10 }));
    const categories = toCategories(rows);
    expect(categories).toHaveLength(MAX_CATEGORY_SLICES);
    expect(categories.slice(0, -1).map((item) => item.label)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(categories.at(-1)).toMatchObject({ key: 'everything-else', label: 'Everything else', cents: 3000 + 2000 + 1000 });
  });

  it('is empty without spending', () => {
    expect(toCategories([])).toEqual([]);
  });
});

describe('toBalancesSummary', () => {
  it('converts to cents and leaves out settled people', () => {
    const summary: BalancesSummaryResponse = {
      owedToYou: 10.5,
      youOwe: 2,
      net: 8.5,
      people: [
        { id: 12, name: 'Fabio', avatar: null, balance: -382.31 },
        { id: 4, name: '', avatar: 'https://example.test/a.png', balance: 0.1 },
        { id: 5, name: 'Sara', avatar: null, balance: 0 },
      ],
    };
    expect(toBalancesSummary(summary)).toEqual({
      owedToYou: 1050,
      youOwe: 200,
      net: 850,
      people: [
        { id: 12, name: 'Fabio', avatar: null, balance: -38231 },
        { id: 4, name: 'Someone', avatar: 'https://example.test/a.png', balance: 10 },
      ],
    });
  });
});

describe('wording', () => {
  it('says the net balance in words', () => {
    expect(netWording(1200, format)).toEqual({ text: "Overall, you're owed €12.00", tone: 'positive' });
    expect(netWording(-61883, format)).toEqual({ text: 'Overall, you owe €618.83', tone: 'negative' });
    expect(netWording(0, format)).toEqual({ text: "You're all settled up", tone: 'secondary' });
  });

  it('counts pending shares', () => {
    expect(pendingWording(1)).toBe('1 share');
    expect(pendingWording(29)).toBe('29 shares');
    expect(pendingWording(0)).toBe('0 shares');
  });

  it('rounds percentages without hiding small slices', () => {
    expect(percentText(0.2838)).toBe('28%');
    expect(percentText(0.001)).toBe('<1%');
    expect(percentText(0)).toBe('0%');
    expect(percentText(1)).toBe('100%');
  });
});

describe('chart summaries', () => {
  const week = (cents: number[]): DaySpending[] =>
    cents.map((value, weekday) => ({
      weekday,
      shortLabel: weekdayName(weekday, 'en-US', 'short'),
      label: weekdayName(weekday, 'en-US', 'long'),
      cents: value,
      isToday: false,
    }));

  it('describes the week', () => {
    expect(weekSummary(week([8033, 0, 19913, 100, 0, 0, 0]), format)).toBe(
      'You spent €280.46 this week, most on Wednesday (€199.13).',
    );
    expect(weekSummary(week([0, 0, 0, 0, 500, 0, 0]), format)).toBe('You spent €5.00 this week, all on Friday.');
    expect(weekSummary(week([0, 0, 0, 0, 0, 0, 0]), format)).toBe("You haven't spent anything this week.");
    expect(weekDetails(week([100, 0, 0, 0, 0, 0, 250]), format)).toBe(
      'Monday €1.00, Tuesday nothing, Wednesday nothing, Thursday nothing, Friday nothing, Saturday nothing, Sunday €2.50',
    );
  });

  it('describes the categories', () => {
    const categories = toCategories([
      { name: 'Other', value: 609.41 },
      { name: 'Travel', value: 578.95 },
    ]);
    expect(categoriesSummary(categories, format)).toBe(
      'Your groups spent €1188.36 this month. Most went on Other (€609.41, 51%).',
    );
    expect(categoriesSummary(categories.slice(0, 1), format)).toBe('Your groups spent €609.41 this month, all on Other.');
    expect(categoriesSummary([], format)).toBe('No expenses in your groups this month yet.');
  });

  it('describes the months', () => {
    const months: MonthTotals[] = [
      { month: 10, shortLabel: 'Nov', label: 'November', total: 40134, settled: 0 },
      { month: 11, shortLabel: 'Dec', label: 'December', total: 214675, settled: 1037 },
    ];
    expect(monthsSummary(months, format)).toBe(
      'Your groups spent €2548.09 in the last 2 months and you were paid back €10.37. Busiest month: December (€2146.75).',
    );
    expect(monthsSummary([{ ...months[0]!, settled: 0 }], format)).toBe(
      'Your groups spent €401.34 this month and nobody paid you back yet. Busiest month: November (€401.34).',
    );
    expect(monthsSummary(months.map((month) => ({ ...month, total: 0, settled: 0 })), format)).toBe(
      'Nothing was spent or settled in your groups in the last 2 months.',
    );
    expect(monthsDetails(months, format)).toBe(
      'November: €401.34 spent, €0.00 settled; December: €2146.75 spent, €10.37 settled',
    );
  });
});
