import type { QueryClient } from '@tanstack/react-query';

import { notificationKeys } from '@/features/activity/api';
import { queryKeys } from '@/features/api/endpoints';
import { invalidateBalances, invalidateGroups } from '@/features/query/invalidate';

/** Reloads what a notification is about, and the unread count. */
export function refreshAfterNotification(client: QueryClient, type: string | null): void {
  void client.invalidateQueries({ queryKey: notificationKeys.all });
  switch (type) {
    case 'friend_request':
    case 'friend_request_accepted':
      void client.invalidateQueries({ queryKey: queryKeys.friends });
      void client.invalidateQueries({ queryKey: queryKeys.activity });
      return;
    case 'group_invite':
    case 'group_invite_accepted':
      void invalidateGroups(client);
      return;
    default:
      // An expense, or something this version doesn't know.
      void invalidateBalances(client);
  }
}
