// The app's view of groups: API responses converted once to cents and parsed dates, plus the
// merged history and the wording of balances. Pure functions, used by the query hooks.

import type {
  GroupDetailResponse,
  GroupExpense,
  GroupSettlement,
  GroupSummary,
  GroupType,
  MyGroupInvitesResponse,
} from '@settlr/api-types';

import { parseApiDate } from '@/features/dates/dates';
import { type Cents, eurosToCents } from '@/features/money';

export interface GroupListItem {
  id: number;
  name: string;
  type: string;
  memberCount: number;
  /** Your balance in the group. Positive: you're owed. */
  balance: Cents;
  totalSpent: Cents;
  /** Milliseconds, or null when nothing happened yet. */
  lastActive: number | null;
}

export interface GroupInviteItem {
  id: number;
  groupId: number;
  groupName: string;
  inviterName: string;
  createdAt: number | null;
}

export interface GroupMemberItem {
  id: number;
  name: string;
  avatar: string | null;
  isMe: boolean;
  /** The member's balance in the group. Positive: they get money back. */
  balance: Cents;
  /** Positive: this member owes you. Always 0 for yourself. */
  balanceWithYou: Cents;
}

/** Your part in an expense. */
export type Involvement =
  | { kind: 'lent'; cents: Cents }
  | { kind: 'borrowed'; cents: Cents }
  /** You paid only for yourself, or you're not part of it at all. */
  | { kind: 'none' };

export interface ExpenseHistoryItem {
  kind: 'expense';
  key: string;
  id: number;
  description: string;
  amount: Cents;
  category: string | null;
  createdAt: number | null;
  paidBy: { id: number; name: string };
  paidByYou: boolean;
  participantCount: number;
  involvement: Involvement;
}

export interface SettlementHistoryItem {
  kind: 'settlement';
  key: string;
  id: number;
  createdAt: number | null;
  payer: { id: number; name: string; isMe: boolean };
  payee: { id: number; name: string; isMe: boolean };
  amount: Cents;
  note: string | null;
}

export type HistoryItem = ExpenseHistoryItem | SettlementHistoryItem;

export interface GroupDetail {
  id: number;
  name: string;
  type: string;
  createdBy: number | null;
  memberCount: number;
  totalSpent: Cents;
  balance: Cents;
  /** You first, then the others in the API's order. */
  members: GroupMemberItem[];
  /** Expenses and settlements, newest first. */
  history: HistoryItem[];
}

export const GROUP_TYPES: readonly { value: GroupType; label: string }[] = [
  { value: 'trip', label: 'Trip' },
  { value: 'roommates', label: 'Roommates' },
  { value: 'event', label: 'Event' },
  { value: 'other', label: 'Other' },
];

export function toGroupList(groups: readonly GroupSummary[]): GroupListItem[] {
  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    type: group.type,
    memberCount: group.members,
    balance: eurosToCents(group.balance),
    totalSpent: eurosToCents(group.totalSpent),
    lastActive: parseApiDate(group.lastActive),
  }));
}

export function toInvites(response: MyGroupInvitesResponse): GroupInviteItem[] {
  return response.invites.map((invite) => ({
    id: invite.id,
    groupId: invite.group_id,
    groupName: invite.group_name || 'A group',
    inviterName: invite.inviter_name,
    createdAt: parseApiDate(invite.created_at),
  }));
}

/**
 * Your user id as far as the group can tell: the payer of an expense you paid. Used only when the
 * account hasn't loaded yet.
 */
function inferMyId(response: GroupDetailResponse): number | null {
  return response.expenses.find((expense) => expense.paidByYou)?.paid_by.id ?? null;
}

export function toGroupDetail(response: GroupDetailResponse, myId: number | null): GroupDetail {
  const me = myId ?? inferMyId(response);
  const members = response.members.map((member) => ({
    id: member.id,
    name: member.name,
    avatar: member.avatar,
    isMe: member.id === me,
    balance: eurosToCents(member.balance),
    balanceWithYou: member.id === me ? 0 : eurosToCents(member.balanceWithYou),
  }));
  members.sort((a, b) => Number(b.isMe) - Number(a.isMe));

  return {
    id: response.group.id,
    name: response.group.name,
    type: response.group.type,
    createdBy: response.group.created_by,
    memberCount: response.group.memberCount,
    totalSpent: eurosToCents(response.group.totalSpent),
    balance: eurosToCents(response.group.balance),
    members,
    history: mergeHistory(response.expenses, response.settlements, me),
  };
}

export function involvementOf(expense: GroupExpense, myId: number | null): Involvement {
  const amount = eurosToCents(expense.amount);
  const mySplit = myId === null ? undefined : expense.splits.find((split) => split.user_id === myId);
  // Without a known id, the API's yourShare is the best guess (it's the whole amount when you paid
  // and aren't in the splits).
  const myShare =
    mySplit !== undefined
      ? eurosToCents(mySplit.amount_owed)
      : myId === null && !expense.paidByYou
        ? eurosToCents(expense.yourShare)
        : 0;
  if (expense.paidByYou) {
    const lent = amount - myShare;
    return lent > 0 ? { kind: 'lent', cents: lent } : { kind: 'none' };
  }
  return myShare > 0 ? { kind: 'borrowed', cents: myShare } : { kind: 'none' };
}

export function mergeHistory(
  expenses: readonly GroupExpense[],
  settlements: readonly GroupSettlement[],
  myId: number | null,
): HistoryItem[] {
  const items: HistoryItem[] = [
    ...expenses.map(
      (expense): ExpenseHistoryItem => ({
        kind: 'expense',
        key: `e-${expense.id}`,
        id: expense.id,
        description: expense.description || 'Expense',
        amount: eurosToCents(expense.amount),
        category: expense.category || null,
        createdAt: parseApiDate(expense.created_at),
        paidBy: expense.paid_by,
        paidByYou: expense.paidByYou,
        participantCount: expense.splits.length,
        involvement: involvementOf(expense, myId),
      }),
    ),
    ...settlements.map(
      (settlement): SettlementHistoryItem => ({
        kind: 'settlement',
        key: `s-${settlement.id}`,
        id: settlement.id,
        createdAt: parseApiDate(settlement.created_at),
        payer: { ...settlement.payer, isMe: settlement.payer.id === myId },
        payee: { ...settlement.payee, isMe: settlement.payee.id === myId },
        amount: eurosToCents(settlement.amount),
        note: settlement.note,
      }),
    ),
  ];
  // Newest first. Undated items go last; ties keep the newest id first.
  return items.sort(
    (a, b) =>
      (b.createdAt ?? -Infinity) - (a.createdAt ?? -Infinity) ||
      (a.kind === b.kind ? b.id - a.id : a.kind === 'settlement' ? -1 : 1),
  );
}

// ---------------------------------------------------------------------------------------------
// Wording. Balances are always said in words, never shown by colour alone.
// ---------------------------------------------------------------------------------------------

export type BalanceTone = 'positive' | 'negative' | 'secondary';

export interface BalanceWording {
  text: string;
  tone: BalanceTone;
}

type Format = (cents: Cents) => string;

/** Your balance in a group: "You're owed €12.00", "You owe €12.00", "You're settled up". */
export function yourBalance(cents: Cents, format: Format): BalanceWording {
  if (cents > 0) return { text: `You're owed ${format(cents)}`, tone: 'positive' };
  if (cents < 0) return { text: `You owe ${format(-cents)}`, tone: 'negative' };
  return { text: "You're settled up", tone: 'secondary' };
}

/** A member's balance with you: "Owes you €5.00", "You owe them €5.00", "Settled with you". */
export function balanceWithYou(cents: Cents, format: Format): BalanceWording {
  if (cents > 0) return { text: `Owes you ${format(cents)}`, tone: 'positive' };
  if (cents < 0) return { text: `You owe them ${format(-cents)}`, tone: 'negative' };
  return { text: 'Settled with you', tone: 'secondary' };
}

/** A member's balance in the whole group: "Gets back €5.00 overall", "Owes €5.00 overall". */
export function memberOverall(cents: Cents, format: Format, isMe = false): string {
  if (cents > 0) return `${isMe ? 'You get' : 'Gets'} back ${format(cents)} overall`;
  if (cents < 0) return `${isMe ? 'You owe' : 'Owes'} ${format(-cents)} overall`;
  return isMe ? "You're settled up overall" : 'Settled up overall';
}

/** Your part in an expense: "You lent €6.66", "You borrowed €3.33", "Not involved". */
export function involvementWording(involvement: Involvement, format: Format, paidByYou: boolean): BalanceWording {
  if (involvement.kind === 'lent') return { text: `You lent ${format(involvement.cents)}`, tone: 'positive' };
  if (involvement.kind === 'borrowed') return { text: `You borrowed ${format(involvement.cents)}`, tone: 'negative' };
  return { text: paidByYou ? 'Just for you' : 'Not involved', tone: 'secondary' };
}

/** "Marco paid you", "You paid Anna", "Marco paid Anna". */
export function settlementTitle(item: SettlementHistoryItem): string {
  const payer = item.payer.isMe ? 'You' : item.payer.name;
  const payee = item.payee.isMe ? 'you' : item.payee.name;
  return `${payer} paid ${payee}`;
}

export function groupTypeLabel(type: string): string | null {
  return GROUP_TYPES.find((option) => option.value === type && type !== 'other')?.label ?? null;
}
