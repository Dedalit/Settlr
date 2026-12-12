import type { CreateGroupInviteResponse, GroupPendingInvitesResponse } from '@settlr/api-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/features/api/api';
import { fetchFriends, queryKeys } from '@/features/api/endpoints';
import { parseApiDate } from '@/features/dates/dates';
import { suggestNotifications } from '@/features/notifications/ask';

import type { InvitableFriend, PendingInvite } from './model';

// Inviting friends to a group. The group's pending invites live under the group's own key, so
// refreshing a group (or all groups) refreshes them too.

export const groupPendingInvitesKey = (groupId: number) => [...queryKeys.group(groupId), 'invites'] as const;

const fetchGroupPendingInvites = (groupId: number, signal?: AbortSignal) =>
  api.get<GroupPendingInvitesResponse>(`/api/groups/${groupId}/invites`, { signal });

const inviteToGroup = (groupId: number, userId: number) =>
  api.post<CreateGroupInviteResponse>(`/api/groups/${groupId}/invites`, { userId });

/** Your friends, by name (GET /api/friends). */
export function useInvitableFriends() {
  return useQuery({
    queryKey: queryKeys.friends,
    queryFn: ({ signal }) => fetchFriends(signal),
    select: (response): InvitableFriend[] =>
      response.friends
        .map((friend) => ({ id: friend.id, name: friend.name, username: friend.username, avatar: friend.avatar }))
        .sort((a, b) => a.name.localeCompare(b.name)),
  });
}

/** Invites of one group still waiting for an answer (GET /api/groups/:id/invites). */
export function useGroupPendingInvites(groupId: number) {
  return useQuery({
    queryKey: groupPendingInvitesKey(groupId),
    queryFn: ({ signal }) => fetchGroupPendingInvites(groupId, signal),
    select: (response): PendingInvite[] =>
      response.invites.map((invite) => ({
        id: invite.id,
        userId: invite.invitee_id,
        name: invite.invitee_name,
        createdAt: parseApiDate(invite.created_at),
      })),
  });
}

/** Invites one friend. Each row has its own, so several invites can be sent at once. */
export function useInviteToGroup(groupId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) => inviteToGroup(groupId, userId),
    onSuccess: suggestNotifications,
    onSettled: () => client.invalidateQueries({ queryKey: groupPendingInvitesKey(groupId) }),
  });
}
