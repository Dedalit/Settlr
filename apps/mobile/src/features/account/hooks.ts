import type { AccountResponse, UpdateAccountRequest, UpdateAccountResponse } from '@settlr/api-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/features/api/api';
import { fetchBalancesSummary, queryKeys } from '@/features/api/endpoints';
import { invalidateBalances } from '@/features/query/invalidate';
import { eurosToCents } from '@/features/money';

const updateAccount = (body: UpdateAccountRequest) => api.patch<UpdateAccountResponse>('/api/account', body);

/** DELETE /api/account. Needs a sign-in from the last 10 minutes (403 `reauthentication_required`). */
export const deleteAccount = () => api.delete<{ success: true }>('/api/account');

export const NAME_MAX_LENGTH = 80;

/**
 * Changes your name (PATCH /api/account). Shown right away from the cache, then everything that
 * shows names (groups, friends, activity) refetches.
 */
export function useUpdateName() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => updateAccount({ name: name.trim() }),
    onSuccess: async (_data, name) => {
      client.setQueryData<AccountResponse>(queryKeys.account, (current) =>
        current ? { ...current, user: { ...current.user, full_name: name.trim() } } : current,
      );
      await Promise.all([client.invalidateQueries({ queryKey: queryKeys.account }), invalidateBalances(client)]);
    },
  });
}

/** What you owe and are owed in total, in cents (GET /api/balances/summary). */
export function useOpenBalances() {
  return useQuery({
    queryKey: queryKeys.balancesSummary,
    queryFn: ({ signal }) => fetchBalancesSummary(signal),
    select: (response) => ({ youOwe: eurosToCents(response.youOwe), owedToYou: eurosToCents(response.owedToYou) }),
  });
}
