import type { AnswerGroupInviteRequest, CreateGroupRequest } from '@settlr/api-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { useMyId } from '@/features/account/use-me';
import {
  answerGroupInvite,
  createGroup,
  fetchGroup,
  fetchGroupInvites,
  fetchGroups,
  leaveGroup,
  queryKeys,
  renameGroup,
} from '@/features/api/endpoints';
import { suggestNotifications } from '@/features/notifications/ask';
import { invalidateBalances, invalidateGroups } from '@/features/query/invalidate';

import { toGroupDetail, toGroupList, toInvites } from './model';

/** Your groups with your balance in each (GET /api/groups). */
export function useGroups() {
  return useQuery({
    queryKey: queryKeys.groupList,
    queryFn: ({ signal }) => fetchGroups(signal),
    select: (response) => toGroupList(response.groups),
  });
}

/** Group invites waiting for you (GET /api/groups/invites). */
export function useGroupInvites() {
  return useQuery({
    queryKey: queryKeys.groupInvites,
    queryFn: ({ signal }) => fetchGroupInvites(signal),
    select: toInvites,
  });
}

/** One group with its members and history (GET /api/groups/:id). */
export function useGroup(id: number | null) {
  const myId = useMyId();
  const select = useCallback((response: Parameters<typeof toGroupDetail>[0]) => toGroupDetail(response, myId), [myId]);
  return useQuery({
    queryKey: queryKeys.group(id ?? 0),
    queryFn: ({ signal }) => fetchGroup(id!, signal),
    enabled: id !== null,
    select,
  });
}

export function useCreateGroup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateGroupRequest) => createGroup(body),
    onSuccess: () => {
      suggestNotifications();
      return invalidateGroups(client);
    },
  });
}

export function useRenameGroup(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => renameGroup(id, { name }),
    onSuccess: () => invalidateGroups(client),
  });
}

/**
 * Leaving a group. The API refuses with `outstanding_balance` while you have a balance in it.
 * The group's own cached detail isn't refetched (you can't see it anymore); call
 * `forgetGroup` once the screen is gone.
 */
export function useLeaveGroup(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => leaveGroup(id),
    onSuccess: async () => {
      await client.cancelQueries({ queryKey: queryKeys.group(id) });
      await Promise.all([
        client.invalidateQueries({
          queryKey: queryKeys.groups,
          predicate: (query) => !isGroupDetailKey(query.queryKey, id),
        }),
        client.invalidateQueries({ queryKey: queryKeys.friends }),
        client.invalidateQueries({ queryKey: queryKeys.dashboard }),
        client.invalidateQueries({ queryKey: queryKeys.activity }),
        client.invalidateQueries({ queryKey: queryKeys.balancesSummary }),
      ]);
    },
  });
}

/** Drops a group's cached detail, e.g. after leaving it. */
export function useForgetGroup() {
  const client = useQueryClient();
  return useCallback((id: number) => client.removeQueries({ queryKey: queryKeys.group(id), exact: true }), [client]);
}

export function useAnswerGroupInvite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: number } & AnswerGroupInviteRequest) => answerGroupInvite(id, { action }),
    // Accepting changes your groups and balances; declining only the invite list.
    onSuccess: (_data, { action }) => {
      if (action !== 'accept') return client.invalidateQueries({ queryKey: queryKeys.groupInvites });
      suggestNotifications();
      return invalidateBalances(client);
    },
  });
}

function isGroupDetailKey(key: readonly unknown[], id: number): boolean {
  const detail = queryKeys.group(id);
  return key.length === detail.length && detail.every((part, index) => key[index] === part);
}
