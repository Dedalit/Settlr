import type { QueryClient } from '@tanstack/react-query';

import { queryKeys } from '@/features/api/endpoints';
import { balanceWidget } from '@/features/widget/balance-widget';

/**
 * After anything that moves money (an expense, a settlement, leaving a group): every screen that
 * shows a balance or a total refetches. Queries that aren't on screen are only marked stale.
 * So does the home screen widget, without holding up the caller.
 */
export function invalidateBalances(client: QueryClient): Promise<void> {
  void balanceWidget.refresh();
  return Promise.all(
    [queryKeys.groups, queryKeys.friends, queryKeys.dashboard, queryKeys.activity, queryKeys.balancesSummary].map(
      (queryKey) => client.invalidateQueries({ queryKey }),
    ),
  ).then(() => undefined);
}

/** After a change to a group's name or membership. */
export function invalidateGroups(client: QueryClient): Promise<void> {
  return Promise.all(
    [queryKeys.groups, queryKeys.activity, queryKeys.dashboard].map((queryKey) => client.invalidateQueries({ queryKey })),
  ).then(() => undefined);
}
