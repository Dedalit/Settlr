import type { BalancesSummaryResponse } from '@settlr/api-types';

import { formatMoney } from '@/features/money/money';

import { NO_DATA, OUTDATED_AFTER_MS, SIGNED_OUT, type WidgetBalancesProps, balancesTimeline, messageTimeline } from './model';

const NOW = Date.UTC(2026, 11, 11, 12);
const format = (cents: number) => formatMoney(cents, { locale: 'en-US' });

const PEOPLE: BalancesSummaryResponse['people'] = [
  { id: 4, name: 'Luca Romano', avatar: 'https://example.test/luca.png', balance: -12.5 },
  { id: 11, name: 'Anna Marino', avatar: null, balance: 8.1 },
];

function timeline(summary: Partial<BalancesSummaryResponse> = {}, friendIds: number[] = []) {
  return balancesTimeline(
    {
      summary: { owedToYou: 8.1, youOwe: 12.5, net: -4.4, people: PEOPLE, ...summary },
      friendIds: new Set(friendIds),
    },
    NOW,
    format,
  );
}

const props = (...args: Parameters<typeof timeline>) => timeline(...args)[0]!.props as WidgetBalancesProps;

describe('balancesTimeline', () => {
  it('says in words who owes whom', () => {
    expect(props({ net: -4.4 })).toMatchObject({ title: 'You owe', amount: '€4.40', spoken: 'You owe €4.40 overall' });
    expect(props({ net: 1234.5 })).toMatchObject({
      title: "You're owed",
      amount: '€1,234.50',
      spoken: "You're owed €1,234.50 overall",
    });
  });

  it('shows no amount when everything is settled', () => {
    const settled = props({ owedToYou: 0, youOwe: 0, net: 0, people: [] });
    expect(settled).toMatchObject({ title: 'All settled up', people: [] });
    expect(settled).not.toHaveProperty('amount');
  });

  it("doesn't call it settled when balances only cancel out", () => {
    const even = props({ owedToYou: 10, youOwe: 10, net: 0 });
    expect(even.title).toBe("You're even");
    expect(even.people).toHaveLength(2);
  });

  it('shows up to three people, with what they owe you or you owe them', () => {
    expect(props().people).toEqual([
      { name: 'Luca Romano', detail: 'you owe €12.50' },
      { name: 'Anna Marino', detail: 'owes you €8.10' },
    ]);
    const many = [1, 2, 3, 4].map((id) => ({ id, name: `Person ${id}`, avatar: null, balance: id }));
    expect(props({ people: many }).people).toHaveLength(3);
  });

  it('leaves out settled people and names the nameless', () => {
    const people = [
      { id: 1, name: 'Settled', avatar: null, balance: 0 },
      { id: 2, name: '  ', avatar: null, balance: 1 },
    ];
    expect(props({ people }).people.map((person) => person.name)).toEqual(['Someone']);
  });

  it('links only to friends, who have a page', () => {
    const [luca, anna] = props({}, [4]).people;
    expect(luca?.url).toBe('settlr://friends/4');
    expect(anna).not.toHaveProperty('url');
  });

  it('marks the same numbers as out of date a day later', () => {
    const [fresh, old, ...rest] = timeline();
    expect(rest).toEqual([]);
    expect(fresh).toMatchObject({ date: new Date(NOW), props: { outdated: false, updatedAt: NOW } });
    expect(old).toEqual({
      date: new Date(NOW + OUTDATED_AFTER_MS),
      props: { ...fresh!.props, outdated: true },
    });
  });

  it('holds only what iOS can store and the widget shows', () => {
    for (const entry of [...timeline({}, [4]), ...timeline({ net: 0, people: [] })]) {
      // A property list can't hold null or undefined: storing one would crash.
      expect(JSON.stringify(entry.props, (_key, value: unknown) => value ?? 'EMPTY')).not.toContain('EMPTY');
      expect(Object.values(entry.props)).not.toContain(undefined);
      expect(JSON.stringify(entry.props)).not.toContain('luca.png');
    }
  });
});

describe('messageTimeline', () => {
  it.each([SIGNED_OUT, NO_DATA])('replaces everything with one entry without numbers: $message', (message) => {
    const entries = messageTimeline(message, NOW);
    expect(entries).toEqual([{ date: new Date(NOW), props: message }]);
    expect(JSON.stringify(entries[0]!.props)).not.toMatch(/[\d€]/);
  });
});
