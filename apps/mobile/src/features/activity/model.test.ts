import type { ActivityItem, ActivityResponse, AppNotification } from '@settlr/api-types';

import {
  ACTIVITY_FILTERS,
  type ActivityEntry,
  countText,
  dayTitle,
  entryLink,
  entrySentence,
  filterEntries,
  formatTimeOfDay,
  groupByDay,
  sortNewestFirst,
  toActivityEntries,
} from './model';

function item(overrides: Partial<ActivityItem> & { id: string }): ActivityItem {
  return {
    type: 'expense_added',
    group: 'Flat 4B',
    actor: 'Alice Rossi',
    action: 'added expense: Dinner — €12.00',
    amount: 12,
    time: '2026-12-10T16:53:28.192565+00:00',
    ...overrides,
  };
}

function notification(
  overrides: Partial<AppNotification> & { id: number },
): Pick<AppNotification, 'id' | 'type' | 'actor_id' | 'payload'> {
  return { type: 'expense_added', actor_id: 2, payload: {}, ...overrides };
}

const groups = [
  { id: 1, name: 'Flat 4B' },
  { id: 13, name: 'Barcelona' },
  { id: 21, name: 'Barcelona' },
  { id: 3, name: 'Ski weekend' },
];

describe('entrySentence', () => {
  it('takes the description out of an expense entry and leaves the amount to the amount field', () => {
    expect(entrySentence(item({ id: '1' }))).toBe('Alice Rossi added “Dinner”');
    expect(entrySentence(item({ id: '1', action: 'added expense: Taxi — €1,234.50' }))).toBe('Alice Rossi added “Taxi”');
    expect(entrySentence(item({ id: '1', action: 'added expense: A — B — €3.00' }))).toBe('Alice Rossi added “A — B”');
    expect(entrySentence(item({ id: '1', action: 'added expense:  — €3.00' }))).toBe('Alice Rossi added an expense');
  });

  it('uses the API sentence for everything else', () => {
    expect(entrySentence(item({ id: 'n-1', action: "added an expense you're part of" }))).toBe(
      "Alice Rossi added an expense you're part of",
    );
    expect(entrySentence(item({ id: '2', type: 'settlement', action: 'settled up with Marco' }))).toBe(
      'Alice Rossi settled up with Marco',
    );
    expect(entrySentence(item({ id: '3', type: 'group_created', actor: '', action: 'created the group' }))).toBe(
      'Someone created the group',
    );
  });
});

describe('entryLink with ids from the API', () => {
  // Data that would link the entries by name or notification: the ids win over it.
  const context = {
    notifications: [notification({ id: 1, type: 'friend_request_accepted', actor_id: 4 })],
    groups,
  };
  const ids = { groupId: null, actorId: 2, friendId: null };

  it('opens the group', () => {
    expect(entryLink(item({ ...ids, id: '41', groupId: 21, group: 'Barcelona' }), context)).toEqual({ kind: 'group', id: 21 });
    expect(entryLink(item({ ...ids, id: 'n-9', type: 'group_invite_accepted', groupId: 3 }), {})).toEqual({ kind: 'group', id: 3 });
  });

  it('opens the friend', () => {
    const accepted = { ...ids, id: 'n-1', type: 'friend_request_accepted' as const, group: null };
    expect(entryLink(item({ ...accepted, friendId: 7 }), context)).toEqual({ kind: 'friend', id: 7 });
    // A request you accepted.
    expect(entryLink(item({ ...accepted, type: 'friend_request', friendId: 7 }), {})).toEqual({ kind: 'friend', id: 7 });
  });

  it('makes no link when there is nothing to open, whatever the other data says', () => {
    expect(entryLink(item({ ...ids, id: '41', group: 'Flat 4B' }), context)).toBeNull();
    expect(entryLink(item({ ...ids, id: 'n-1', type: 'friend_request_accepted', group: null }), context)).toBeNull();
  });
});

describe('entryLink without ids (older API)', () => {
  const notifications = [
    notification({ id: 1, payload: { group_id: 13, group_name: 'Barcelona' } }),
    notification({ id: 2, type: 'friend_request_accepted', actor_id: 4 }),
    notification({ id: 3, type: 'friend_request', actor_id: 5 }),
    notification({ id: 4, type: 'group_invite', payload: { group_id: 99 } }),
    notification({ id: 5, type: 'group_invite_accepted', payload: { group_id: '3' } }),
  ];
  const context = { notifications, groups };

  it('links notifications to their group, when you are in it', () => {
    expect(entryLink(item({ id: 'n-1', group: 'Barcelona' }), context)).toEqual({ kind: 'group', id: 13 });
    expect(entryLink(item({ id: 'n-5', type: 'group_invite_accepted' }), context)).toEqual({ kind: 'group', id: 3 });
    // An invitation to a group you haven't joined: nothing to open.
    expect(entryLink(item({ id: 'n-4', type: 'group_invite' }), context)).toBeNull();
  });

  it('links an accepted friend request to the friend', () => {
    expect(entryLink(item({ id: 'n-2', type: 'friend_request_accepted', group: null }), context)).toEqual({
      kind: 'friend',
      id: 4,
    });
    expect(entryLink(item({ id: 'n-3', type: 'friend_request', group: null }), context)).toBeNull();
  });

  it('links activity log entries by group name only when the name is unique', () => {
    expect(entryLink(item({ id: '41', group: 'Flat 4B' }), context)).toEqual({ kind: 'group', id: 1 });
    expect(entryLink(item({ id: '42', group: 'Barcelona' }), context)).toBeNull();
    expect(entryLink(item({ id: '43', group: 'A group I left' }), context)).toBeNull();
    expect(entryLink(item({ id: '44', group: null }), context)).toBeNull();
  });

  it('makes no link without the data to check it', () => {
    expect(entryLink(item({ id: 'n-1' }), {})).toBeNull();
    expect(entryLink(item({ id: 'n-1' }), { notifications })).toBeNull();
    expect(entryLink(item({ id: '41' }), {})).toBeNull();
    expect(entryLink(item({ id: 'n-77' }), context)).toBeNull();
  });
});

describe('toActivityEntries', () => {
  it('converts amounts and times, and sorts newest first with undated entries last', () => {
    const response: ActivityResponse = {
      activities: [
        item({ id: '1', time: 'not a date', amount: null, type: 'group_created', action: 'created the group' }),
        item({ id: '2', time: '2026-12-09T10:00:00Z', amount: 1.005 }),
        item({ id: 'n-1', time: '2026-12-10T10:00:00.123456+00:00', amount: null, action: "added an expense you're part of" }),
      ],
    };
    const entries = toActivityEntries(response, { groups });
    expect(entries.map((entry) => [entry.key, entry.amount, entry.time, entry.kindLabel])).toEqual([
      ['n-1', null, Date.UTC(2026, 11, 10, 10, 0, 0, 123), 'Expense'],
      ['2', 101, Date.UTC(2026, 11, 9, 10), 'Expense'],
      ['1', null, null, 'New group'],
    ]);
    expect(entries[1]!.link).toEqual({ kind: 'group', id: 1 });
  });

  it('keeps the API order for entries at the same time', () => {
    const entries = sortNewestFirst([
      { key: 'a', time: 5 },
      { key: 'b', time: 5 },
      { key: 'c', time: 9 },
    ]);
    expect(entries.map((entry) => entry.key)).toEqual(['c', 'a', 'b']);
  });
});

describe('filters', () => {
  const entries = toActivityEntries({
    activities: [
      item({ id: '1' }),
      item({ id: '2', type: 'settlement', action: 'settled up with Marco', amount: 5 }),
      item({ id: 'n-3', type: 'friend_request', group: null, action: 'sent you a friend request', amount: null }),
      item({ id: 'n-4', type: 'group_invite', action: 'invited you to join Trip', amount: null }),
      item({ id: '5', type: 'member_joined', action: 'joined the group', amount: null }),
      item({ id: '6', type: 'member_removed', action: 'left the group', amount: null }),
      item({ id: '7', type: 'group_renamed', action: 'renamed the group', amount: null }),
      item({ id: '8', type: 'something_new', action: 'did something', amount: null }),
    ],
  });
  const keys = (list: ActivityEntry[]) => list.map((entry) => entry.key).sort();

  it('shows everything under All, including types this version does not know', () => {
    expect(filterEntries(entries, 'all')).toHaveLength(8);
  });

  it('shows one kind of event per filter', () => {
    expect(keys(filterEntries(entries, 'expenses'))).toEqual(['1']);
    expect(keys(filterEntries(entries, 'settlements'))).toEqual(['2']);
    expect(keys(filterEntries(entries, 'friends'))).toEqual(['n-3', 'n-4']);
    expect(keys(filterEntries(entries, 'members'))).toEqual(['5', '6']);
  });

  it('has a title, an empty state and a count for every filter', () => {
    for (const option of ACTIVITY_FILTERS) {
      expect(option.title).not.toBe('');
      expect(option.emptyTitle).not.toBe('');
      expect(option.emptyMessage).not.toBe('');
    }
    expect(countText(38, 'all')).toBe('38 entries');
    expect(countText(1, 'all')).toBe('1 entry');
    expect(countText(29, 'expenses')).toBe('29 expenses');
    expect(countText(1, 'settlements')).toBe('1 settlement');
    expect(countText(2, 'friends')).toBe('2 requests and invitations');
    expect(countText(0, 'members')).toBe('No member changes');
  });
});

describe('days', () => {
  // Thursday 10 December 2026, 15:00 local time.
  const now = new Date(2026, 11, 10, 15, 0).getTime();
  const at = (month: number, day: number, hour: number, minute = 0, year = 2026) =>
    new Date(year, month, day, hour, minute).getTime();

  it('names today, yesterday and older days', () => {
    expect(dayTitle(at(11, 10, 0, 5), 'en-GB', now)).toBe('Today');
    expect(dayTitle(at(11, 9, 23, 59), 'en-GB', now)).toBe('Yesterday');
    expect(dayTitle(at(11, 7, 12), 'en-GB', now)).toBe('Monday 7 December');
    expect(dayTitle(at(11, 7, 12), 'en-US', now)).toBe('Monday, December 7');
    expect(dayTitle(at(11, 31, 12, 0, 2025), 'en-GB', now)).toBe('Wednesday, 31 December 2025');
  });

  it('knows yesterday across a month boundary', () => {
    const first = new Date(2026, 11, 1, 9, 0).getTime();
    expect(dayTitle(at(10, 30, 20), 'en-GB', first)).toBe('Yesterday');
  });

  it('formats the time of day in the locale', () => {
    expect(formatTimeOfDay(at(11, 10, 16, 53), 'en-GB')).toBe('16:53');
    expect(formatTimeOfDay(at(11, 10, 16, 53), 'en-US').replace(/\s/g, ' ')).toBe('4:53 PM');
  });

  it('groups entries by local day, newest day first, undated last', () => {
    const entry = (key: string, time: number | null): ActivityEntry => ({
      key,
      type: 'expense_added',
      sentence: key,
      kindLabel: 'Expense',
      group: null,
      amount: null,
      time,
      link: null,
    });
    const days = groupByDay(
      [
        entry('old', at(11, 7, 9)),
        entry('undated', null),
        entry('morning', at(11, 10, 8)),
        entry('late-yesterday', at(11, 9, 23, 30)),
        entry('afternoon', at(11, 10, 14)),
      ],
      'en-GB',
      now,
    );
    expect(days.map((day) => [day.title, day.entries.map((e) => e.key)])).toEqual([
      ['Today', ['afternoon', 'morning']],
      ['Yesterday', ['late-yesterday']],
      ['Monday 7 December', ['old']],
      ['Earlier', ['undated']],
    ]);
    expect(days[0]!.key).toBe('2026-12-10');
  });

  it('has no days without entries', () => {
    expect(groupByDay([], 'en-GB', now)).toEqual([]);
  });
});
