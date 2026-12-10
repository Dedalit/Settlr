import type { DashboardResponse, FriendsResponse } from '@settlr/api-types';
import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { fetchBalancesSummary, fetchDashboard, fetchFriends, queryKeys } from '@/features/api/endpoints';
import { useMoney } from '@/features/money';

import { toBalancesSummary, toDashboard } from './model';

/** Totals and chart data for Home (GET /api/dashboard), in cents with labels in the device locale. */
export function useDashboard() {
  const { locale } = useMoney();
  const select = useCallback((response: DashboardResponse) => toDashboard(response, locale), [locale]);
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => fetchDashboard(signal),
    select,
  });
}

/** Your totals and the three people with the largest open balance (GET /api/balances/summary). */
export function useBalancesSummary() {
  return useQuery({
    queryKey: queryKeys.balancesSummary,
    queryFn: ({ signal }) => fetchBalancesSummary(signal),
    select: toBalancesSummary,
  });
}

const selectFriendIds = (response: FriendsResponse): ReadonlySet<number> =>
  new Set(response.friends.map((friend) => friend.id));

/**
 * The ids of your friends (shares the friends list's cache). Balances also come from people
 * you only share groups with; only friends have a page.
 */
export function useFriendIds() {
  return useQuery({
    queryKey: queryKeys.friends,
    queryFn: ({ signal }) => fetchFriends(signal),
    select: selectFriendIds,
  });
}
