import type { UserSearchResponse } from '@settlr/api-types';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';

import { fetchFriend, fetchFriends, queryKeys } from '@/features/api/endpoints';
import { suggestNotifications } from '@/features/notifications/ask';

import { answerFriendRequest, removeFriendship, searchUsers, sendFriendRequest, userSearchKeys } from './api';
import { toFriendDetail, toFriends, toSearchResults } from './model';

/** Your friends with their balances, and the requests waiting for you (GET /api/friends). */
export function useFriends({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.friends,
    queryFn: ({ signal }) => fetchFriends(signal),
    enabled,
    select: toFriends,
  });
}

/** One friend with your balance and history together (GET /api/friends/:id). */
export function useFriend(id: number | null) {
  return useQuery({
    queryKey: queryKeys.friend(id ?? 0),
    queryFn: ({ signal }) => fetchFriend(id!, signal),
    enabled: id !== null,
    select: toFriendDetail,
  });
}

/** `value`, once it has stopped changing for `delay` ms. */
export function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * People matching a name, username or complete email address (GET /api/users?q=). Friends and
 * people who sent you a request are left out by the API. `query` null: no search.
 */
export function useUserSearch(query: string | null) {
  return useQuery({
    queryKey: userSearchKeys.query(query ?? ''),
    queryFn: ({ signal }) => searchUsers(query!, signal),
    enabled: query !== null,
    select: (response) => toSearchResults(response.users),
    // Keeps the last results on screen while the next search loads.
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    gcTime: 60_000,
  });
}

export function useSendFriendRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId }: { userId: number; name: string }) => sendFriendRequest(userId),
    onSuccess: (_data, { userId }) => {
      // Every search showing this person says "Request sent" right away.
      client.setQueriesData<UserSearchResponse>({ queryKey: userSearchKeys.all }, (old) =>
        old ? { users: old.users.map((user) => (user.id === userId ? { ...user, requestSent: true } : user)) } : old,
      );
      void client.invalidateQueries({ queryKey: userSearchKeys.all });
      suggestNotifications();
    },
  });
}

export function useAnswerFriendRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ friendshipId, action }: { friendshipId: number; action: 'accept' | 'reject'; name: string }) =>
      answerFriendRequest(friendshipId, { action }),
    // A new friend can come with a balance from groups you already share.
    onSuccess: (_data, { action }) => {
      if (action === 'accept') suggestNotifications();
      return Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.friends }),
        client.invalidateQueries({ queryKey: userSearchKeys.all }),
      ]);
    },
  });
}

/**
 * Removing a friend deletes the friendship; shared expenses and balances stay. The friend's page
 * can't be loaded anymore, so its cached data is dropped instead of refetched.
 */
export function useRemoveFriend() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ friendshipId }: { friendshipId: number; friendId: number; name: string }) =>
      removeFriendship(friendshipId),
    onSuccess: async (_data, { friendId }) => {
      const detail = queryKeys.friend(friendId);
      await client.cancelQueries({ queryKey: detail, exact: true });
      // Removed from the list: nothing shows the page, drop it now. Removed on the page itself:
      // the screen drops it once it's gone (useForgetFriend), so it doesn't flash "not found".
      if ((client.getQueryCache().find({ queryKey: detail, exact: true })?.getObserversCount() ?? 0) === 0) {
        client.removeQueries({ queryKey: detail, exact: true });
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.friends, predicate: (query) => !sameKey(query.queryKey, detail) }),
        client.invalidateQueries({ queryKey: userSearchKeys.all }),
      ]);
    },
  });
}

/** Drops a friend's cached page, e.g. once the screen of a removed friend is gone. */
export function useForgetFriend() {
  const client = useQueryClient();
  return useCallback((id: number) => client.removeQueries({ queryKey: queryKeys.friend(id), exact: true }), [client]);
}

function sameKey(key: readonly unknown[], other: readonly unknown[]): boolean {
  return key.length === other.length && other.every((part, index) => key[index] === part);
}
