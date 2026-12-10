// Who an expense is for: a group (all its members can take part) or one friend (you and them; the
// API uses or creates your two-person group).

import type { FriendDetail } from '@/features/friends/model';
import type { GroupDetail } from '@/features/groups/model';

export interface ExpenseParticipant {
  id: number;
  name: string;
  avatar: string | null;
  isMe: boolean;
}

export type ExpenseTarget =
  | { kind: 'group'; id: number; name: string; avatar: null; participants: ExpenseParticipant[] }
  | { kind: 'friend'; id: number; name: string; avatar: string | null; participants: ExpenseParticipant[] };

export function groupExpenseTarget(group: GroupDetail): ExpenseTarget {
  return {
    kind: 'group',
    id: group.id,
    name: group.name,
    avatar: null,
    participants: group.members.map(({ id, name, avatar, isMe }) => ({ id, name, avatar, isMe })),
  };
}

/** You first, then the friend. */
export function friendExpenseTarget(friend: FriendDetail): ExpenseTarget {
  return {
    kind: 'friend',
    id: friend.id,
    name: friend.name,
    avatar: friend.avatar,
    participants: [
      { id: friend.me.id, name: friend.me.name, avatar: null, isMe: true },
      { id: friend.id, name: friend.name, avatar: friend.avatar, isMe: false },
    ],
  };
}

/** The part of the request that says where the expense goes. */
export function targetParams(target: ExpenseTarget): { groupId: number } | { friendId: number } {
  return target.kind === 'group' ? { groupId: target.id } : { friendId: target.id };
}
