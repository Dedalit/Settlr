import type { GroupDetailResponse, GroupExpense, GroupSettlement } from '@settlr/api-types';

import {
  balanceWithYou,
  involvementOf,
  involvementWording,
  memberOverall,
  mergeHistory,
  settlementTitle,
  toGroupDetail,
  toGroupList,
  toInvites,
  yourBalance,
  type SettlementHistoryItem,
} from './model';

const format = (cents: number) => `€${(cents / 100).toFixed(2)}`;

function expense(overrides: Partial<GroupExpense> & { id: number }): GroupExpense {
  return {
    description: `Expense ${overrides.id}`,
    amount: 10,
    category: '',
    img_url: null,
    created_at: '2026-12-05T10:00:00.000+01:00',
    paid_by: { id: 1, name: 'Alice' },
    splits: [],
    yourShare: 0,
    paidByYou: false,
    ...overrides,
  };
}

function settlement(overrides: Partial<GroupSettlement> & { id: number }): GroupSettlement {
  return {
    created_at: '2026-12-05T10:00:00.000+01:00',
    payer: { id: 2, name: 'Marco' },
    payee: { id: 1, name: 'Alice' },
    amount: 5,
    note: null,
    ...overrides,
  };
}

describe('toGroupList', () => {
  it('converts euros to cents and parses dates', () => {
    expect(
      toGroupList([
        {
          id: 2,
          name: 'Flat 4B',
          image_url: null,
          type: 'roommates',
          members: 4,
          balance: -328.85,
          totalSettls: 2,
          totalSpent: 1594.21,
          lastActive: '2026-12-07T22:09:08.63+01:00',
        },
        {
          id: 3,
          name: 'New',
          image_url: null,
          type: 'other',
          members: 1,
          balance: 0,
          totalSettls: 0,
          totalSpent: 0,
          lastActive: null,
        },
      ]),
    ).toEqual([
      {
        id: 2,
        name: 'Flat 4B',
        type: 'roommates',
        memberCount: 4,
        balance: -32885,
        totalSpent: 159421,
        lastActive: Date.UTC(2026, 11, 7, 21, 9, 8, 630),
      },
      { id: 3, name: 'New', type: 'other', memberCount: 1, balance: 0, totalSpent: 0, lastActive: null },
    ]);
  });
});

describe('toInvites', () => {
  it('maps invites and names a group without a name', () => {
    expect(
      toInvites({
        invites: [
          {
            id: 9,
            group_id: 5,
            group_name: '',
            inviter_id: 2,
            inviter_name: 'Marco',
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
      }),
    ).toEqual([{ id: 9, groupId: 5, groupName: 'A group', inviterName: 'Marco', createdAt: Date.UTC(2026, 11, 1) }]);
  });
});

describe('involvementOf', () => {
  const splits = [
    { user_id: 1, name: 'Alice', amount_owed: 3.33 },
    { user_id: 2, name: 'Marco', amount_owed: 3.33 },
    { user_id: 3, name: 'Anna', amount_owed: 3.34 },
  ];

  it('you paid: you lent what the others owe', () => {
    expect(involvementOf(expense({ id: 1, splits, paidByYou: true, yourShare: 3.33 }), 1)).toEqual({
      kind: 'lent',
      cents: 667,
    });
  });

  it('you paid for others only: you lent everything', () => {
    const others = splits.slice(1);
    expect(involvementOf(expense({ id: 1, amount: 6.67, splits: others, paidByYou: true, yourShare: 6.67 }), 1)).toEqual({
      kind: 'lent',
      cents: 667,
    });
  });

  it('you paid only for yourself: nothing lent', () => {
    expect(
      involvementOf(expense({ id: 1, amount: 5, splits: [{ user_id: 1, name: 'Alice', amount_owed: 5 }], paidByYou: true }), 1),
    ).toEqual({ kind: 'none' });
  });

  it('someone else paid: you borrowed your share', () => {
    expect(
      involvementOf(expense({ id: 1, paid_by: { id: 2, name: 'Marco' }, splits, yourShare: 3.33 }), 1),
    ).toEqual({ kind: 'borrowed', cents: 333 });
  });

  it("someone else paid and you're not in it", () => {
    expect(involvementOf(expense({ id: 1, paid_by: { id: 2, name: 'Marco' }, splits: splits.slice(1) }), 1)).toEqual({
      kind: 'none',
    });
  });

  it('falls back to yourShare when your id is not known', () => {
    expect(involvementOf(expense({ id: 1, paid_by: { id: 2, name: 'Marco' }, splits, yourShare: 3.33 }), null)).toEqual({
      kind: 'borrowed',
      cents: 333,
    });
    // Paid by you but your split can't be found without an id: everything counts as lent.
    expect(involvementOf(expense({ id: 1, splits, paidByYou: true, yourShare: 3.33 }), null)).toEqual({
      kind: 'lent',
      cents: 1000,
    });
  });
});

describe('mergeHistory', () => {
  it('merges expenses and settlements, newest first', () => {
    const history = mergeHistory(
      [
        expense({ id: 1, created_at: '2026-12-01T10:00:00Z' }),
        expense({ id: 2, created_at: '2026-12-03T10:00:00Z' }),
        expense({ id: 3, created_at: '2026-12-02T10:00:00.123456Z' }),
      ],
      [
        settlement({ id: 7, created_at: '2026-12-02T12:00:00Z' }),
        settlement({ id: 8, created_at: '2026-12-04T09:00:00+01:00' }),
      ],
      1,
    );
    expect(history.map((item) => item.key)).toEqual(['s-8', 'e-2', 's-7', 'e-3', 'e-1']);
  });

  it('keeps a stable order for equal times and puts undated items last', () => {
    const history = mergeHistory(
      [
        expense({ id: 1, created_at: '2026-12-01T10:00:00Z' }),
        expense({ id: 2, created_at: '2026-12-01T10:00:00Z' }),
        expense({ id: 3, created_at: 'not a date' }),
      ],
      [settlement({ id: 4, created_at: '2026-12-01T10:00:00Z' })],
      1,
    );
    expect(history.map((item) => item.key)).toEqual(['s-4', 'e-2', 'e-1', 'e-3']);
  });

  it('names untitled expenses and empty categories', () => {
    const [item] = mergeHistory([expense({ id: 1, description: '', category: '' })], [], 1);
    expect(item).toMatchObject({ description: 'Expense', category: null });
  });

  it('marks you in settlements', () => {
    const [item] = mergeHistory([], [settlement({ id: 1 })], 1) as SettlementHistoryItem[];
    expect(settlementTitle(item!)).toBe('Marco paid you');
    const [other] = mergeHistory(
      [],
      [settlement({ id: 2, payer: { id: 1, name: 'Alice' }, payee: { id: 3, name: 'Anna' } })],
      1,
    ) as SettlementHistoryItem[];
    expect(settlementTitle(other!)).toBe('You paid Anna');
    const [third] = mergeHistory([], [settlement({ id: 3, payee: { id: 3, name: 'Anna' } })], 1) as SettlementHistoryItem[];
    expect(settlementTitle(third!)).toBe('Marco paid Anna');
  });
});

describe('toGroupDetail', () => {
  const response: GroupDetailResponse = {
    group: {
      id: 2,
      name: 'Flat 4B',
      image_url: null,
      type: 'roommates',
      created_at: '2026-12-01T00:00:00Z',
      created_by: 2,
      memberCount: 3,
      totalSpent: 30,
      balance: -5.5,
    },
    members: [
      { id: 2, name: 'Marco', avatar: null, balance: 10, balanceWithYou: 5.5 },
      { id: 1, name: 'Alice', avatar: null, balance: -5.5, balanceWithYou: 0 },
      { id: 3, name: 'Anna', avatar: null, balance: -4.5, balanceWithYou: 0 },
    ],
    expenses: [expense({ id: 1, paid_by: { id: 2, name: 'Marco' }, amount: 30 })],
    settlements: [],
  };

  it('puts you first and converts amounts', () => {
    const detail = toGroupDetail(response, 1);
    expect(detail.members.map((member) => [member.name, member.isMe])).toEqual([
      ['Alice', true],
      ['Marco', false],
      ['Anna', false],
    ]);
    expect(detail.balance).toBe(-550);
    expect(detail.totalSpent).toBe(3000);
    expect(detail.members[1]!.balanceWithYou).toBe(550);
    expect(detail.history).toHaveLength(1);
  });

  it('finds you from an expense you paid when the account is not loaded', () => {
    const detail = toGroupDetail(
      { ...response, expenses: [expense({ id: 1, paid_by: { id: 1, name: 'Alice' }, paidByYou: true })] },
      null,
    );
    expect(detail.members[0]).toMatchObject({ name: 'Alice', isMe: true });
  });
});

describe('wording', () => {
  it('says your balance in words', () => {
    expect(yourBalance(1250, format)).toEqual({ text: "You're owed €12.50", tone: 'positive' });
    expect(yourBalance(-1250, format)).toEqual({ text: 'You owe €12.50', tone: 'negative' });
    expect(yourBalance(0, format)).toEqual({ text: "You're settled up", tone: 'secondary' });
  });

  it('says a member balance with you in words', () => {
    expect(balanceWithYou(500, format).text).toBe('Owes you €5.00');
    expect(balanceWithYou(-500, format).text).toBe('You owe them €5.00');
    expect(balanceWithYou(0, format).text).toBe('Settled with you');
  });

  it('says a member balance in the group in words', () => {
    expect(memberOverall(500, format)).toBe('Gets back €5.00 overall');
    expect(memberOverall(-500, format)).toBe('Owes €5.00 overall');
    expect(memberOverall(0, format)).toBe('Settled up overall');
    expect(memberOverall(-500, format, true)).toBe('You owe €5.00 overall');
  });

  it('says your part in an expense', () => {
    expect(involvementWording({ kind: 'lent', cents: 666 }, format, true).text).toBe('You lent €6.66');
    expect(involvementWording({ kind: 'borrowed', cents: 333 }, format, false).text).toBe('You borrowed €3.33');
    expect(involvementWording({ kind: 'none' }, format, false).text).toBe('Not involved');
    expect(involvementWording({ kind: 'none' }, format, true).text).toBe('Just for you');
  });
});
