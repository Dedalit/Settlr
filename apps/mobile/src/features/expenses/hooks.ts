import type { CreateExpenseRequest } from '@settlr/api-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { createExpense } from '@/features/api/endpoints';
import { suggestNotifications } from '@/features/notifications/ask';
import { invalidateBalances } from '@/features/query/invalidate';
import { isSavedDifferently, mayBeSaved } from '@/features/query/save-attempt';

/**
 * Saves an expense. Never retried automatically; the form resends the same `clientId` when the
 * user tries again, so a request that did reach the server isn't saved twice.
 */
export function useCreateExpense() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateExpenseRequest) => createExpense(body),
    // Not awaited: the sheet closes right away and the screens behind it refetch.
    onSuccess: () => {
      void invalidateBalances(client);
      suggestNotifications();
    },
    // It may have been saved after all: then the screens behind the sheet show it.
    onError: (error) => {
      if (mayBeSaved(error) || isSavedDifferently(error)) void invalidateBalances(client);
    },
  });
}
