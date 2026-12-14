// The app's view of friends: API responses converted once to cents and parsed dates, the history
// with a friend in the same shape as a group's, and the wording of balances. Pure functions, used
// by the query hooks.

import type {
  FriendDetailResponse,
  FriendTransaction,
  FriendsResponse,
  UserSearchResult,
} from '@settlr/api-types';

import { parseApiDate } from '@/features/dates/dates';
import type { BalanceWording } from '@/features/groups/model';
import { type Cents, eurosToCents } from '@/features/money';

export interface FriendListItem {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
  /** The accepted friendship (removing the friend deletes it). */
  friendshipId: number;
  /** Positive: the friend owes you. Negative: you owe the friend. */
  balance: Cents;
  /** Milliseconds, or null when you've never shared anything. */
  lastActive: number | null;
}

export interface FriendRequestItem {
  friendshipId: number;
  /** The person who sent the request. */
  userId: number;
  name: string;
  username: string | null;
  avatar: string | null;
}

export interface FriendsData {
  /** Alphabetical. */
  friends: FriendListItem[];
  requests: FriendRequestItem[];
}

/** One expense or settlement between you and a friend, newest first. */
export type FriendHistoryItem =
  | {
      kind: 'expense';
      key: string;
      description: string;
      group: string | null;
      createdAt: number | null;
      /** You paid (the friend owes you their share) or they paid (you owe your share). */
      paidByYou: boolean;
      /** The whole expense, or null when the API doesn't send it. */
      total: Cents | null;
      /** See features/expenses/categories. */
      category: string | null;
      /** The friend's share when you paid, your share when they paid. */
      share: Cents;
    }
  | {
      kind: 'settlement';
      key: string;
      group: string | null;
      createdAt: number | null;
      /** True when you paid the friend. */
      paidByYou: boolean;
      amount: Cents;
    };

export interface FriendDetail {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
  /** The accepted friendship, or null when the API doesn't send it (the friends list has it too). */
  friendshipId: number | null;
  /** Positive: the friend owes you. */
  balance: Cents;
  /** You, so a new expense with this friend can include you. */
  me: { id: number; name: string };
  history: FriendHistoryItem[];
}

export interface UserSearchItem {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
  /** You already sent this person a request. */
  requestSent: boolean;
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

export function toFriends(response: FriendsResponse): FriendsData {
  const friends = response.friends
    .map((friend) => ({
      id: friend.id,
      name: friend.name || 'Settlr user',
      username: friend.username || null,
      avatar: friend.avatar || null,
      friendshipId: friend.friendship_id,
      balance: eurosToCents(friend.balance ?? 0),
      lastActive: parseApiDate(friend.lastActive),
    }))
    .sort(byName);
  const requests = response.requests.map((request) => ({
    friendshipId: request.friendship_id,
    userId: request.id,
    name: request.name || 'Settlr user',
    username: request.username || null,
    avatar: request.avatar || null,
  }));
  return { friends, requests };
}

/**
 * The API writes its descriptions as sentences ("Dinner — split with Anna", "Dinner — your
 * share"); the app shows the expense's own description and says the rest in its own words.
 */
function expenseDescription(text: string, friendName: string): string {
  for (const suffix of [` — split with ${friendName}`, ' — your share']) {
    if (text.endsWith(suffix)) return text.slice(0, -suffix.length).trim() || 'Expense';
  }
  return text.trim() || 'Expense';
}

/** Who paid: the API's `payerId`, or what the other fields say when it doesn't send that. */
function isPaidByYou(transaction: FriendTransaction, myId: number, friendName: string): boolean {
  const payerId = transaction.payerId ?? null;
  if (payerId !== null) return payerId === myId;
  if (transaction.kind === 'expense') return transaction.direction === 'you-paid';
  // "You settled up with Anna" or "Anna settled up with you".
  return transaction.description === `You settled up with ${friendName}`;
}

export function toHistoryItem(transaction: FriendTransaction, friendName: string, myId: number): FriendHistoryItem {
  const base = {
    key: transaction.id,
    group: transaction.group || null,
    createdAt: parseApiDate(transaction.date),
    paidByYou: isPaidByYou(transaction, myId, friendName),
  };
  if (transaction.kind === 'settlement') {
    return {
      ...base,
      kind: 'settlement',
      amount: eurosToCents(transaction.amount),
    };
  }
  const total = transaction.total ?? null;
  return {
    ...base,
    kind: 'expense',
    description: expenseDescription(transaction.description, friendName),
    total: total === null ? null : eurosToCents(total),
    category: transaction.category || null,
    share: eurosToCents(transaction.amount),
  };
}

export function toFriendDetail(response: FriendDetailResponse): FriendDetail {
  const friend = response.friend;
  const name = friend.name || 'Settlr user';
  const history = response.transactions.map((transaction) => toHistoryItem(transaction, friend.name, response.me.id));
  // Newest first (the API sorts too); undated entries last.
  history.sort((a, b) => (b.createdAt ?? -Infinity) - (a.createdAt ?? -Infinity));
  return {
    id: friend.id,
    name,
    username: friend.username || null,
    avatar: friend.avatar || null,
    friendshipId: friend.friendship_id ?? null,
    balance: eurosToCents(friend.balance ?? 0),
    me: { id: response.me.id, name: response.me.name || 'You' },
    history,
  };
}

export function toSearchResults(users: readonly UserSearchResult[]): UserSearchItem[] {
  return users.map((user) => ({
    id: user.id,
    name: user.name || 'Settlr user',
    username: user.username || null,
    avatar: user.avatar || null,
    requestSent: user.requestSent,
  }));
}

// ---------------------------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------------------------

/** Names and usernames need this many characters before searching; email addresses are complete. */
export const MIN_SEARCH_LENGTH = 2;

/** The text sent to the API, or null when there's nothing worth searching for yet. */
export function searchQuery(input: string): string | null {
  const text = input.trim();
  return text.length >= MIN_SEARCH_LENGTH ? text : null;
}

/** The API matches email addresses only when they are complete ("anna@example.com"). */
export function looksLikeEmail(text: string): boolean {
  return /^\S+@\S+$/.test(text.trim());
}

/** Typed something with an @ that isn't a whole address yet, e.g. "anna@". */
export function looksLikePartialEmail(text: string): boolean {
  const value = text.trim();
  return value.includes('@') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// ---------------------------------------------------------------------------------------------
// Wording. Balances are always said in words, never shown by colour alone.
// ---------------------------------------------------------------------------------------------

type Format = (cents: Cents) => string;

/** A friend's balance with you: "Owes you €5.00", "You owe €5.00", "Settled up". */
export function friendBalance(cents: Cents, format: Format): BalanceWording {
  if (cents > 0) return { text: `Owes you ${format(cents)}`, tone: 'positive' };
  if (cents < 0) return { text: `You owe ${format(-cents)}`, tone: 'negative' };
  return { text: 'Settled up', tone: 'secondary' };
}

/** The balance at the top of a friend's page: "Anna owes you €5.00", "You owe Anna €5.00". */
export function friendBalanceHeadline(cents: Cents, name: string, format: Format): BalanceWording {
  if (cents > 0) return { text: `${name} owes you ${format(cents)}`, tone: 'positive' };
  if (cents < 0) return { text: `You owe ${name} ${format(-cents)}`, tone: 'negative' };
  return { text: "You're settled up", tone: 'secondary' };
}

/** Who paid an expense and how much: "You paid €30.00", "Anna paid €30.00". */
export function friendExpensePaid(
  item: Extract<FriendHistoryItem, { kind: 'expense' }>,
  friendName: string,
  format: Format,
): string {
  const paid = item.paidByYou ? 'You paid' : `${friendName} paid`;
  return item.total === null ? paid : `${paid} ${format(item.total)}`;
}

/** Your part in an expense with a friend: "You lent €5.00", "You borrowed €5.00". */
export function friendShareWording(item: Extract<FriendHistoryItem, { kind: 'expense' }>, format: Format): BalanceWording {
  if (item.share <= 0) return { text: item.paidByYou ? 'Nothing lent' : 'Not involved', tone: 'secondary' };
  return item.paidByYou
    ? { text: `You lent ${format(item.share)}`, tone: 'positive' }
    : { text: `You borrowed ${format(item.share)}`, tone: 'negative' };
}

/** "You paid Anna", "Anna paid you". */
export function friendSettlementTitle(item: Extract<FriendHistoryItem, { kind: 'settlement' }>, friendName: string): string {
  return item.paidByYou ? `You paid ${friendName}` : `${friendName} paid you`;
}
