// Settling up: who pays whom, how much can be recorded, and the request. Pure functions in cents.
//
// A balance is always seen from your side: positive means the other person owes you (they pay),
// negative means you owe them (you pay). The API works out the direction itself from the same
// balance; the app only says it in words and keeps the amount between one cent and what's owed.

import type { CreateSettlementRequest, Friend, FriendDetailResponse } from '@settlr/api-types';

import type { GroupMemberItem } from '@/features/groups/model';
import { type Cents, centsToEuros, eurosToCents } from '@/features/money';

/** Longest note kept with a payment. */
export const SETTLEMENT_NOTE_MAX_LENGTH = 100;

/** Someone you can settle up with. */
export interface SettleCandidate {
  id: number;
  name: string;
  avatar: string | null;
  /** Positive: they owe you. Negative: you owe them. Never 0 in a list of candidates. */
  balance: Cents;
}

export type SettleDirection = 'they-pay' | 'you-pay';

/** Who pays: the person who owes. Null when nobody owes anything. */
export function directionOf(balance: Cents): SettleDirection | null {
  if (balance > 0) return 'they-pay';
  if (balance < 0) return 'you-pay';
  return null;
}

/** "Fabio pays you", "You pay Fabio", "You're settled up with Fabio". */
export function directionSentence(name: string, balance: Cents): string {
  const direction = directionOf(balance);
  if (direction === 'they-pay') return `${name} pays you`;
  if (direction === 'you-pay') return `You pay ${name}`;
  return `You're settled up with ${name}`;
}

/**
 * The open balance in words: "Fabio owes you €12.00 in Wedding gifts.",
 * "You owe Fabio €12.00 in total." (no group: all groups together).
 */
export function openBalanceSentence(
  name: string,
  balance: Cents,
  format: (cents: Cents) => string,
  groupName?: string | null,
): string {
  const where = groupName ? ` in ${groupName}` : ' in total';
  if (balance > 0) return `${name} owes you ${format(balance)}${where}.`;
  if (balance < 0) return `You owe ${name} ${format(-balance)}${where}.`;
  return `You're settled up with ${name}${groupName ? ` in ${groupName}` : ''}.`;
}

/** The most that can be recorded: the whole open balance. */
export function maxSettlement(balance: Cents): Cents {
  return Math.abs(balance);
}

export type AmountProblem = 'missing' | 'zero' | 'too_much';

/** Why an amount can't be recorded, or null when it can (one cent up to the open balance). */
export function settlementAmountProblem(amount: Cents | null, balance: Cents): AmountProblem | null {
  if (amount === null) return 'missing';
  if (amount <= 0) return 'zero';
  if (amount > maxSettlement(balance)) return 'too_much';
  return null;
}

export function amountProblemMessage(problem: AmountProblem, balance: Cents, format: (cents: Cents) => string): string {
  switch (problem) {
    case 'missing':
      return 'Enter the amount.';
    case 'zero':
      return 'Enter an amount above zero.';
    case 'too_much':
      return `That's more than what's owed. Enter up to ${format(maxSettlement(balance))}.`;
  }
}

/**
 * What a payment without a group does in the groups you share (the API divides it): paying everything
 * settles all of them, paying less goes to the largest debts first. Null when settling inside a group.
 */
export function sharedGroupsNote(groupId: number | null, partial: boolean): string | null {
  if (groupId !== null) return null;
  return partial
    ? 'This goes towards the largest debts in the groups you share.'
    : 'This also settles the groups you share.';
}

export interface SettlementInput {
  personId: number;
  amount: Cents;
  /** Recorded in this group; null for the overall balance (the API divides it over your groups). */
  groupId: number | null;
  note: string;
  clientId: string;
}

export function buildCreateSettlementRequest(input: SettlementInput): CreateSettlementRequest {
  const note = input.note.trim().slice(0, SETTLEMENT_NOTE_MAX_LENGTH);
  return {
    payeeId: input.personId,
    amount: centsToEuros(input.amount),
    ...(input.groupId !== null ? { groupId: input.groupId } : {}),
    ...(note ? { note } : {}),
    clientId: input.clientId,
  };
}

/** Only people with an open balance, largest first, then by name. */
export function openCandidates(people: readonly SettleCandidate[]): SettleCandidate[] {
  return people
    .filter((person) => person.balance !== 0)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name));
}

/** Group members you have a balance with inside the group (never yourself). */
export function candidatesFromGroup(members: readonly GroupMemberItem[]): SettleCandidate[] {
  return openCandidates(
    members
      .filter((member) => !member.isMe)
      .map((member) => ({ id: member.id, name: member.name, avatar: member.avatar, balance: member.balanceWithYou })),
  );
}

/** Friends with an open balance across all groups. */
export function candidatesFromFriends(friends: readonly Friend[]): SettleCandidate[] {
  return openCandidates(
    friends.map((friend) => ({
      id: friend.id,
      name: friend.name,
      avatar: friend.avatar,
      balance: eurosToCents(friend.balance),
    })),
  );
}

/** One friend and your overall balance with them (may be 0). */
export function candidateFromFriendDetail(response: FriendDetailResponse): SettleCandidate {
  return {
    id: response.friend.id,
    name: response.friend.name,
    avatar: response.friend.avatar,
    balance: eurosToCents(response.friend.balance),
  };
}
