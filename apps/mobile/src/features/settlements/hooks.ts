import type { CreateSettlementRequest, CreateSettlementResponse } from '@settlr/api-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/features/api/api';
import { fetchFriend, fetchFriends, queryKeys } from '@/features/api/endpoints';
import { invalidateBalances } from '@/features/query/invalidate';
import { isSavedDifferently, mayBeSaved } from '@/features/query/save-attempt';

import { candidateFromFriendDetail, candidatesFromFriends } from './model';

const createSettlement = (body: CreateSettlementRequest) =>
  api.post<CreateSettlementResponse>('/api/settlements', body);

/** Friends you have an open balance with, across all groups (GET /api/friends). */
export function useSettleFriends() {
  return useQuery({
    queryKey: queryKeys.friends,
    queryFn: ({ signal }) => fetchFriends(signal),
    select: (response) => ({
      hasFriends: response.friends.length > 0,
      candidates: candidatesFromFriends(response.friends),
    }),
  });
}

/** One friend and your overall balance with them (GET /api/friends/:id). */
export function useSettleFriend(id: number | null) {
  return useQuery({
    queryKey: queryKeys.friend(id ?? 0),
    queryFn: ({ signal }) => fetchFriend(id!, signal),
    enabled: id !== null,
    select: candidateFromFriendDetail,
  });
}

/**
 * Records a payment. Never retried automatically; the form resends the same `clientId` when the
 * user tries again, so a request that did reach the server isn't recorded twice.
 */
export function useCreateSettlement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSettlementRequest) => createSettlement(body),
    // Not awaited: the sheet closes right away and the screens behind it refetch.
    onSuccess: () => {
      void invalidateBalances(client);
    },
    // It may have been recorded after all: then the balances show it.
    onError: (error) => {
      if (mayBeSaved(error) || isSavedDifferently(error)) void invalidateBalances(client);
    },
  });
}
