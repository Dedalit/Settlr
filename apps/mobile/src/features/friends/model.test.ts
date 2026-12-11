import type { FriendDetailResponse, FriendsResponse } from '@settlr/api-types';

import { ApiError } from '@/features/api/errors';

import { friendErrorMessage } from './errors';
import {
  friendBalance,
  friendBalanceHeadline,
  friendExpensePaid,
  friendSettlementTitle,
  friendShareWording,
  looksLikeEmail,
  looksLikePartialEmail,
  searchQuery,
  toFriendDetail,
  toFriends,
  toSearchResults,
  type FriendHistoryItem,
} from './model';

const format = (cents: number) => `€${(cents / 100).toFixed(2)}`;

type ExpenseItem = Extract<FriendHistoryItem, { kind: 'expense' }>;
type SettlementItem = Extract<FriendHistoryItem, { kind: 'settlement' }>;

describe('toFriends', () => {
  const response: FriendsResponse = {
    friends: [
      {
        id: 8,
        name: 'Paolo Greco',
        username: 'paolo',
        avatar: null,
        friendship_id: 24,
        balance: -12.5,
        settls: 1,
        lastActive: '2026-12-07T22:09:08.63+01:00',
      },
      { id: 1, name: 'alice Rossi', username: null, avatar: '', friendship_id: 3, balance: 0, settls: 0, lastActive: null },
      { id: 9, name: '', username: '', avatar: null, friendship_id: 25, balance: 3.33, settls: 0, lastActive: null },
    ],
    requests: [{ friendship_id: 23, id: 6, name: 'Davide Costa', username: 'davide', avatar: null }],
  };

  it('converts balances to cents, parses dates and sorts by name', () => {
    const { friends, requests } = toFriends(response);
    expect(friends.map((friend) => friend.name)).toEqual(['alice Rossi', 'Paolo Greco', 'Settlr user']);
    expect(friends[1]).toEqual({
      id: 8,
      name: 'Paolo Greco',
      username: 'paolo',
      avatar: null,
      friendshipId: 24,
      balance: -1250,
      lastActive: Date.UTC(2026, 11, 7, 21, 9, 8, 630),
    });
    expect(friends[0]).toMatchObject({ avatar: null, username: null, balance: 0, lastActive: null });
    expect(friends[2]).toMatchObject({ balance: 333, username: null });
    expect(requests).toEqual([{ friendshipId: 23, userId: 6, name: 'Davide Costa', username: 'davide', avatar: null }]);
  });
});

describe('toFriendDetail', () => {
  // As sent by an API from before payerId, total, category and friendship_id were added.
  const response: FriendDetailResponse = {
    friend: { id: 8, name: 'Paolo Greco', avatar: null, username: 'paolo', balance: 7.5 },
    me: { id: 5, name: 'Sara Gallo' },
    transactions: [
      {
        id: 'e-10',
        kind: 'expense',
        group: 'Flat 4B',
        description: 'Dinner — split with Paolo Greco',
        amount: 5,
        date: '2026-12-08T10:00:00Z',
        direction: 'you-paid',
      },
      {
        id: 's-3',
        kind: 'settlement',
        group: '',
        description: 'You settled up with Paolo Greco',
        amount: 20,
        date: '2026-12-09T10:00:00.123456+00:00',
        direction: 'settled',
      },
      {
        id: 'e-11',
        kind: 'expense',
        group: 'Ski weekend',
        description: 'Taxi — with — dashes — your share',
        amount: 2.5,
        date: '2026-12-01T10:00:00Z',
        direction: 'you-owe',
      },
      {
        id: 's-4',
        kind: 'settlement',
        group: 'Flat 4B',
        description: 'Paolo Greco settled up with you',
        amount: 1,
        date: 'not a date',
        direction: 'settled',
      },
      {
        id: 'e-12',
        kind: 'expense',
        group: '',
        description: ' — your share',
        amount: 0,
        date: '2026-12-10T08:00:00Z',
        direction: 'you-owe',
      },
    ],
  };

  const detail = toFriendDetail(response);

  it('keeps the friend, you and the balance in cents', () => {
    expect(detail).toMatchObject({
      id: 8,
      name: 'Paolo Greco',
      username: 'paolo',
      balance: 750,
      friendshipId: null,
      me: { id: 5, name: 'Sara Gallo' },
    });
  });

  it('sorts the history newest first, undated last', () => {
    expect(detail.history.map((item) => item.key)).toEqual(['e-12', 's-3', 'e-10', 'e-11', 's-4']);
  });

  it('takes the expense description out of the API sentence', () => {
    const byKey = new Map(detail.history.map((item) => [item.key, item]));
    expect(byKey.get('e-10')).toMatchObject({ kind: 'expense', description: 'Dinner', paidByYou: true, share: 500, group: 'Flat 4B' });
    expect(byKey.get('e-11')).toMatchObject({ description: 'Taxi — with — dashes', paidByYou: false, share: 250 });
    expect(byKey.get('e-12')).toMatchObject({ description: 'Expense', share: 0, group: null });
  });

  it('has no total or category when the API does not send them', () => {
    for (const item of detail.history) {
      if (item.kind === 'expense') expect(item).toMatchObject({ total: null, category: null });
    }
  });

  it('takes who paid a settlement from the sentence when the API does not send the payer', () => {
    const byKey = new Map(detail.history.map((item) => [item.key, item]));
    const mine = byKey.get('s-3') as SettlementItem;
    const theirs = byKey.get('s-4') as SettlementItem;
    expect(mine).toMatchObject({ paidByYou: true, amount: 2000, group: null });
    expect(theirs).toMatchObject({ paidByYou: false, amount: 100, createdAt: null });
    expect(friendSettlementTitle(mine, 'Paolo')).toBe('You paid Paolo');
    expect(friendSettlementTitle(theirs, 'Paolo')).toBe('Paolo paid you');
  });
});

describe('toFriendDetail with payers, totals and categories', () => {
  const base = { group: 'Flat 4B', date: '2026-12-08T10:00:00Z' };
  const detail = toFriendDetail({
    friend: { id: 8, name: 'Paolo Greco', avatar: null, username: null, friendship_id: 24, balance: 0 },
    me: { id: 5, name: 'Sara Gallo' },
    transactions: [
      {
        ...base,
        id: 'e-1',
        kind: 'expense',
        description: 'Dinner — split with Paolo Greco',
        amount: 15,
        direction: 'you-paid',
        payerId: 5,
        total: 30,
        category: 'food',
      },
      {
        ...base,
        id: 'e-2',
        kind: 'expense',
        description: 'Taxi — your share',
        amount: 2.5,
        direction: 'you-owe',
        payerId: 8,
        total: 10.01,
        category: '',
      },
      // The payer wins over the sentence, which an API change could reword.
      {
        ...base,
        id: 's-1',
        kind: 'settlement',
        description: 'A payment',
        amount: 20,
        direction: 'settled',
        payerId: 5,
        total: null,
        category: null,
      },
      {
        ...base,
        id: 's-2',
        kind: 'settlement',
        description: 'You settled up with Paolo Greco',
        amount: 1,
        direction: 'settled',
        payerId: 8,
        total: null,
        category: null,
      },
    ],
  });
  const byKey = new Map(detail.history.map((item) => [item.key, item]));

  it('keeps the friendship, for removing the friend', () => {
    expect(detail.friendshipId).toBe(24);
  });

  it('keeps the whole expense in cents and its category', () => {
    expect(byKey.get('e-1')).toMatchObject({ paidByYou: true, total: 3000, share: 1500, category: 'food' });
    expect(byKey.get('e-2')).toMatchObject({ paidByYou: false, total: 1001, share: 250, category: null });
  });

  it('takes who paid a settlement from the payer', () => {
    expect(byKey.get('s-1')).toMatchObject({ kind: 'settlement', paidByYou: true, amount: 2000 });
    expect(byKey.get('s-2')).toMatchObject({ kind: 'settlement', paidByYou: false, amount: 100 });
  });
});

describe('search', () => {
  it('searches names from two characters on', () => {
    expect(searchQuery(' ')).toBeNull();
    expect(searchQuery(' a ')).toBeNull();
    expect(searchQuery(' an ')).toBe('an');
  });

  it('recognises complete and partial email addresses', () => {
    expect(looksLikeEmail('anna@example.com')).toBe(true);
    expect(looksLikeEmail('anna')).toBe(false);
    expect(looksLikePartialEmail('anna@')).toBe(true);
    expect(looksLikePartialEmail('anna@example')).toBe(true);
    expect(looksLikePartialEmail('anna@example.com')).toBe(false);
    expect(looksLikePartialEmail('anna')).toBe(false);
  });

  it('maps results', () => {
    expect(
      toSearchResults([{ id: 3, name: '', username: 'giulia', avatar: null, requestSent: true }]),
    ).toEqual([{ id: 3, name: 'Settlr user', username: 'giulia', avatar: null, requestSent: true }]);
  });
});

describe('wording', () => {
  it('says a friend balance in words', () => {
    expect(friendBalance(500, format)).toEqual({ text: 'Owes you €5.00', tone: 'positive' });
    expect(friendBalance(-500, format)).toEqual({ text: 'You owe €5.00', tone: 'negative' });
    expect(friendBalance(0, format)).toEqual({ text: 'Settled up', tone: 'secondary' });
  });

  it('says the balance on the friend page with their name', () => {
    expect(friendBalanceHeadline(500, 'Anna', format).text).toBe('Anna owes you €5.00');
    expect(friendBalanceHeadline(-500, 'Anna', format).text).toBe('You owe Anna €5.00');
    expect(friendBalanceHeadline(0, 'Anna', format).text).toBe("You're settled up");
  });

  const item: ExpenseItem = {
    kind: 'expense',
    key: 'e-1',
    description: 'x',
    group: null,
    createdAt: null,
    paidByYou: true,
    total: 1000,
    category: null,
    share: 250,
  };

  it('says who paid an expense and how much', () => {
    expect(friendExpensePaid(item, 'Anna', format)).toBe('You paid €10.00');
    expect(friendExpensePaid({ ...item, paidByYou: false }, 'Anna', format)).toBe('Anna paid €10.00');
    expect(friendExpensePaid({ ...item, total: null }, 'Anna', format)).toBe('You paid');
    expect(friendExpensePaid({ ...item, total: null, paidByYou: false }, 'Anna', format)).toBe('Anna paid');
  });

  it('says your part in an expense', () => {
    expect(friendShareWording(item, format)).toEqual({ text: 'You lent €2.50', tone: 'positive' });
    expect(friendShareWording({ ...item, paidByYou: false }, format)).toEqual({ text: 'You borrowed €2.50', tone: 'negative' });
    expect(friendShareWording({ ...item, share: 0 }, format).text).toBe('Nothing lent');
    expect(friendShareWording({ ...item, paidByYou: false, share: 0 }, format).text).toBe('Not involved');
  });
});

describe('friendErrorMessage', () => {
  const error = (code: string, status = 400) => new ApiError(code, status, 'Server message');

  it('words errors by code', () => {
    expect(friendErrorMessage(error('request_exists'), 'send', 'Anna')).toMatch(/already a friend request between you and Anna/);
    expect(friendErrorMessage(error('not_found', 404), 'send', 'Anna')).toBe("Anna's account doesn't exist anymore.");
    expect(friendErrorMessage(error('not_found', 404), 'remove', 'Anna')).toBe("You and Anna aren't friends anymore.");
    expect(friendErrorMessage(error('not_found', 404), 'accept', 'Anna')).toMatch(/isn't there anymore/);
    expect(friendErrorMessage(error('validation_failed'), 'send', 'Anna')).toBe("You can't add Anna as a friend.");
  });

  it("falls back to the API's message", () => {
    expect(friendErrorMessage(error('something_new'), 'accept', 'Anna')).toBe('Server message');
    expect(friendErrorMessage(new Error('boom'), 'accept', 'Anna')).toBe('Something went wrong. Try again.');
  });
});
