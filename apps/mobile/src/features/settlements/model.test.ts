import type { Friend, FriendDetailResponse } from '@settlr/api-types';

import type { GroupMemberItem } from '@/features/groups/model';
import { formatMoney } from '@/features/money';

import {
  amountProblemMessage,
  buildCreateSettlementRequest,
  candidateFromFriendDetail,
  candidatesFromFriends,
  candidatesFromGroup,
  directionOf,
  directionSentence,
  maxSettlement,
  openBalanceSentence,
  settlementAmountProblem,
  sharedGroupsNote,
} from './model';

const format = (cents: number) => formatMoney(cents, { locale: 'en-US' });

describe('direction', () => {
  it('the person who owes pays', () => {
    expect(directionOf(1250)).toBe('they-pay');
    expect(directionOf(-1)).toBe('you-pay');
    expect(directionOf(0)).toBeNull();
  });

  it('says who pays whom in words', () => {
    expect(directionSentence('Fabio', 1250)).toBe('Fabio pays you');
    expect(directionSentence('Fabio', -1250)).toBe('You pay Fabio');
    expect(directionSentence('Fabio', 0)).toBe("You're settled up with Fabio");
  });

  it('says the open balance in words, in a group or in total', () => {
    expect(openBalanceSentence('Fabio', 1250, format, 'Flat 4B')).toBe('Fabio owes you €12.50 in Flat 4B.');
    expect(openBalanceSentence('Fabio', -99, format, null)).toBe('You owe Fabio €0.99 in total.');
    expect(openBalanceSentence('Fabio', 0, format, 'Flat 4B')).toBe("You're settled up with Fabio in Flat 4B.");
    expect(openBalanceSentence('Fabio', 0, format)).toBe("You're settled up with Fabio.");
  });
});

describe('amount', () => {
  it('can be anything from one cent up to the open balance, whoever pays', () => {
    expect(maxSettlement(-4321)).toBe(4321);
    expect(settlementAmountProblem(4321, -4321)).toBeNull();
    expect(settlementAmountProblem(1, 4321)).toBeNull();
    expect(settlementAmountProblem(4322, 4321)).toBe('too_much');
    expect(settlementAmountProblem(4322, -4321)).toBe('too_much');
    expect(settlementAmountProblem(0, 4321)).toBe('zero');
    expect(settlementAmountProblem(null, 4321)).toBe('missing');
  });

  it('explains the problem', () => {
    expect(amountProblemMessage('too_much', -4321, format)).toBe("That's more than what's owed. Enter up to €43.21.");
    expect(amountProblemMessage('zero', 1, format)).toBe('Enter an amount above zero.');
    expect(amountProblemMessage('missing', 1, format)).toBe('Enter the amount.');
  });
});

describe('sharedGroupsNote', () => {
  it('says what a payment without a group does in the groups you share', () => {
    expect(sharedGroupsNote(null, false)).toBe('This also settles the groups you share.');
    expect(sharedGroupsNote(null, true)).toBe('This goes towards the largest debts in the groups you share.');
  });

  it('says nothing when settling inside one group', () => {
    expect(sharedGroupsNote(10, false)).toBeNull();
    expect(sharedGroupsNote(10, true)).toBeNull();
  });
});

describe('buildCreateSettlementRequest', () => {
  it('sends euros, the group and a trimmed note', () => {
    expect(
      buildCreateSettlementRequest({ personId: 12, amount: 1999, groupId: 10, note: '  Bank transfer ', clientId: 'id-1' }),
    ).toEqual({ payeeId: 12, amount: 19.99, groupId: 10, note: 'Bank transfer', clientId: 'id-1' });
  });

  it('leaves out an empty note and the group for the overall balance', () => {
    expect(buildCreateSettlementRequest({ personId: 3, amount: 10, groupId: null, note: '   ', clientId: 'id-2' })).toEqual({
      payeeId: 3,
      amount: 0.1,
      clientId: 'id-2',
    });
  });

  it('cuts a note that is too long', () => {
    const request = buildCreateSettlementRequest({ personId: 3, amount: 1, groupId: null, note: 'x'.repeat(150), clientId: 'c' });
    expect(request.note).toHaveLength(100);
  });
});

describe('candidates', () => {
  const member = (id: number, name: string, balanceWithYou: number, isMe = false): GroupMemberItem => ({
    id,
    name,
    avatar: null,
    isMe,
    balance: 0,
    balanceWithYou,
  });

  it('group: only others with a balance with you, largest first', () => {
    const candidates = candidatesFromGroup([
      member(1, 'Me', 0, true),
      member(2, 'Bea', -500),
      member(3, 'Carl', 0),
      member(4, 'Ann', 1200),
      member(5, 'Dan', 500),
    ]);
    expect(candidates.map((candidate) => [candidate.name, candidate.balance])).toEqual([
      ['Ann', 1200],
      ['Bea', -500],
      ['Dan', 500],
    ]);
  });

  it('friends: euros to cents, settled friends left out', () => {
    const friend = (id: number, name: string, balance: number): Friend => ({
      id,
      name,
      username: null,
      avatar: null,
      friendship_id: id,
      balance,
      settls: 0,
      lastActive: null,
    });
    expect(candidatesFromFriends([friend(1, 'Ann', 0), friend(2, 'Bea', -12.34), friend(3, 'Carl', 0.004)])).toEqual([
      { id: 2, name: 'Bea', avatar: null, balance: -1234 },
    ]);
  });

  it('one friend keeps a zero balance (the sheet says you are settled up)', () => {
    const response: FriendDetailResponse = {
      friend: { id: 7, name: 'Elena', avatar: null, username: 'elena', balance: 0 },
      me: { id: 1, name: 'Me' },
      transactions: [],
    };
    expect(candidateFromFriendDetail(response)).toEqual({ id: 7, name: 'Elena', avatar: null, balance: 0 });
  });
});
