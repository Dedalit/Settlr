// The app's view of the activity feed (GET /api/activity): one entry per event with its sentence,
// amount in cents, time and, when it can be told, the group or friend it's about. Plus the
// filters and the grouping by day. Pure functions, used by the hooks and the screens.

import type { ActivityItem, ActivityResponse, AppNotification } from '@settlr/api-types';

import { parseApiDate } from '@/features/dates/dates';
import { type Cents, eurosToCents } from '@/features/money';

export type ActivityFilter = 'all' | 'expenses' | 'settlements' | 'friends' | 'members';

export interface ActivityFilterOption {
  id: ActivityFilter;
  title: string;
  /** The entry types it shows; null for everything. */
  types: readonly string[] | null;
  /** Shown when the filter matches nothing. */
  emptyTitle: string;
  emptyMessage: string;
  /** How entries of this filter are counted: "1 expense", "29 expenses". */
  noun: readonly [singular: string, plural: string];
}

export const ACTIVITY_FILTERS: readonly ActivityFilterOption[] = [
  {
    id: 'all',
    title: 'All',
    types: null,
    emptyTitle: 'No activity yet',
    noun: ['entry', 'entries'],
    emptyMessage: 'Expenses, settlements, invitations and friend requests will show here.',
  },
  {
    id: 'expenses',
    title: 'Expenses',
    types: ['expense_added'],
    emptyTitle: 'No expenses yet',
    noun: ['expense', 'expenses'],
    emptyMessage: 'Expenses added in your groups will show here.',
  },
  {
    id: 'settlements',
    title: 'Settlements',
    types: ['settlement'],
    emptyTitle: 'No settlements yet',
    noun: ['settlement', 'settlements'],
    emptyMessage: 'Payments that settle up a balance will show here.',
  },
  {
    id: 'friends',
    title: 'Friends & invites',
    types: ['friend_request', 'friend_request_accepted', 'group_invite', 'group_invite_accepted'],
    emptyTitle: 'No requests or invitations',
    noun: ['request or invitation', 'requests and invitations'],
    emptyMessage: 'Friend requests and group invitations will show here.',
  },
  {
    id: 'members',
    title: 'Members',
    types: ['member_joined', 'member_removed'],
    emptyTitle: 'No member changes yet',
    noun: ['member change', 'member changes'],
    emptyMessage: 'People joining or leaving your groups will show here.',
  },
];

export function filterOption(id: ActivityFilter): ActivityFilterOption {
  return ACTIVITY_FILTERS.find((option) => option.id === id) ?? ACTIVITY_FILTERS[0]!;
}

/** Where tapping an entry goes. */
export type ActivityLink = { kind: 'group'; id: number } | { kind: 'friend'; id: number } | null;

export interface ActivityEntry {
  /** The API's id: "41" for the activity log, "n-12" for a notification. */
  key: string;
  type: string;
  /** "Alice Rossi added “Dinner”", "Marco sent you a friend request". */
  sentence: string;
  /** What kind of event, in words: "Expense", "Settlement", "Friend request", … */
  kindLabel: string;
  group: string | null;
  amount: Cents | null;
  /** Milliseconds, or null when the API's time can't be read. */
  time: number | null;
  link: ActivityLink;
}

/**
 * Used to work out links when the API doesn't send the ids (`groupId`, `friendId`), i.e. when it
 * was deployed before they were added.
 */
export interface LinkContext {
  /** Your notifications (GET /api/notifications): they carry the group and the person's id. */
  notifications?: readonly Pick<AppNotification, 'id' | 'type' | 'actor_id' | 'payload'>[];
  /**
   * Your groups. A group link is only made to a group you're in (an invitation you haven't
   * answered, or a group you left, can't be opened). Activity log entries carry only the group's
   * name: they link when exactly one of your groups has that name.
   */
  groups?: readonly { id: number; name: string }[];
}

const KIND_LABELS: Record<string, string> = {
  expense_added: 'Expense',
  settlement: 'Settlement',
  member_joined: 'New member',
  member_removed: 'Member left',
  group_created: 'New group',
  group_renamed: 'Group renamed',
  friend_request: 'Friend request',
  friend_request_accepted: 'New friend',
  group_invite: 'Group invitation',
  group_invite_accepted: 'Invitation accepted',
};

export function kindLabel(type: string): string {
  return KIND_LABELS[type] ?? 'Update';
}

/** The API writes expense entries as "added expense: Dinner — €12.00"; the amount comes separately. */
const EXPENSE_ACTION = /^added expense: ([\s\S]*?)(?:\s+—\s+€-?[\d.,]+)?$/;

export function entrySentence(item: Pick<ActivityItem, 'type' | 'actor' | 'action'>): string {
  const actor = item.actor || 'Someone';
  const action = (item.action ?? '').trim();
  if (item.type === 'expense_added') {
    const match = EXPENSE_ACTION.exec(action);
    if (match) {
      const description = match[1]!.trim();
      return description ? `${actor} added “${description}”` : `${actor} added an expense`;
    }
  }
  return action ? `${actor} ${action}` : actor;
}

function positiveId(value: unknown): number | null {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}

function groupLink(id: number | null, groups: LinkContext['groups']): ActivityLink {
  if (id === null || !groups) return null;
  return groups.some((group) => group.id === id) ? { kind: 'group', id } : null;
}

function groupLinkByName(name: string | null, groups: LinkContext['groups']): ActivityLink {
  if (!name || !groups) return null;
  const matches = groups.filter((group) => group.name === name);
  return matches.length === 1 ? { kind: 'group', id: matches[0]!.id } : null;
}

type LinkItem = Pick<ActivityItem, 'id' | 'type' | 'group' | 'groupId' | 'friendId'>;

/** What an entry opens: the friend or group the API names, or null when there's nothing to open. */
export function entryLink(item: LinkItem, context: LinkContext): ActivityLink {
  // The ids are null when you can't open the page (a group you left, someone who isn't a friend).
  if (item.groupId !== undefined || item.friendId !== undefined) {
    const friendId = item.friendId ?? null;
    if (friendId !== null) return { kind: 'friend', id: friendId };
    const groupId = item.groupId ?? null;
    return groupId === null ? null : { kind: 'group', id: groupId };
  }
  return guessLink(item, context);
}

/** The link as far as your notifications and groups tell, for an API that doesn't send the ids. */
function guessLink(item: LinkItem, context: LinkContext): ActivityLink {
  if (item.id.startsWith('n-')) {
    const notificationId = positiveId(item.id.slice(2));
    const notification = context.notifications?.find((entry) => entry.id === notificationId);
    if (!notification) return null;
    switch (notification.type) {
      case 'friend_request_accepted': {
        const friendId = positiveId(notification.actor_id);
        return friendId === null ? null : { kind: 'friend', id: friendId };
      }
      case 'expense_added':
      case 'group_invite':
      case 'group_invite_accepted':
        return groupLink(positiveId(notification.payload?.group_id), context.groups);
      default:
        // friend_request: not a friend (yet), so there's no page to open.
        return null;
    }
  }
  return groupLinkByName(item.group, context.groups);
}

export function toActivityEntries(response: ActivityResponse, context: LinkContext = {}): ActivityEntry[] {
  const entries = response.activities.map(
    (item): ActivityEntry => ({
      key: item.id,
      type: item.type,
      sentence: entrySentence(item),
      kindLabel: kindLabel(item.type),
      group: item.group || null,
      amount: item.amount === null || !Number.isFinite(item.amount) ? null : eurosToCents(item.amount),
      time: parseApiDate(item.time),
      link: entryLink(item, context),
    }),
  );
  return sortNewestFirst(entries);
}

/** Newest first; entries without a readable time go last. Keeps the API's order for ties. */
export function sortNewestFirst<T extends { time: number | null }>(entries: readonly T[]): T[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (b.entry.time ?? -Infinity) - (a.entry.time ?? -Infinity) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** "1 expense", "29 expenses", "No expenses". */
export function countText(count: number, filter: ActivityFilter): string {
  const [singular, plural] = filterOption(filter).noun;
  if (count === 0) return `No ${plural}`;
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

export function filterEntries(entries: readonly ActivityEntry[], filter: ActivityFilter): ActivityEntry[] {
  const types = filterOption(filter).types;
  return types === null ? [...entries] : entries.filter((entry) => types.includes(entry.type));
}

// ---------------------------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------------------------

export interface ActivityDay {
  /** "2026-12-10" (local date), or "undated". */
  key: string;
  /** "Today", "Yesterday", "Monday 7 December", "Earlier". */
  title: string;
  entries: ActivityEntry[];
}

function localDayKey(time: number): string {
  const date = new Date(time);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let result = formatters.get(key);
  if (!result) {
    try {
      result = new Intl.DateTimeFormat(locale, options);
    } catch {
      result = new Intl.DateTimeFormat('en-US', options);
    }
    formatters.set(key, result);
  }
  return result;
}

/** "Today", "Yesterday", or the date with its weekday ("Monday 7 December", year if not this year). */
export function dayTitle(time: number, locale: string, now: number = Date.now()): string {
  const key = localDayKey(time);
  if (key === localDayKey(now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === localDayKey(yesterday.getTime())) return 'Yesterday';
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear();
  return formatter(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(time);
}

/** The time of day in the locale: "16:53", "4:53 PM". */
export function formatTimeOfDay(time: number, locale: string): string {
  return formatter(locale, { hour: 'numeric', minute: '2-digit' }).format(time);
}

/** Entries (newest first) in one section per local day, newest day first. */
export function groupByDay(entries: readonly ActivityEntry[], locale: string, now: number = Date.now()): ActivityDay[] {
  const days: ActivityDay[] = [];
  const byKey = new Map<string, ActivityDay>();
  for (const entry of sortNewestFirst(entries)) {
    const key = entry.time === null ? 'undated' : localDayKey(entry.time);
    let day = byKey.get(key);
    if (!day) {
      day = { key, title: entry.time === null ? 'Earlier' : dayTitle(entry.time, locale, now), entries: [] };
      byKey.set(key, day);
      days.push(day);
    }
    day.entries.push(entry);
  }
  return days;
}
