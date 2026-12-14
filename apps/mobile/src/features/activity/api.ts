import type { MarkNotificationsReadResponse, NotificationsResponse } from '@settlr/api-types';

import { api } from '@/features/api/api';

// Fetchers for /api/notifications. The feed itself uses fetchActivity and queryKeys.activity
// in features/api/endpoints.ts.

/** Kept apart from ['activity']: refreshing balances doesn't need to reload the notifications. */
export const notificationKeys = {
  all: ['notifications'] as const,
};

export const fetchNotifications = (signal?: AbortSignal) =>
  api.get<NotificationsResponse>('/api/notifications', { signal });

/** Marks all your notifications as read. Never retried automatically (see features/query). */
export const markNotificationsRead = () => api.patch<MarkNotificationsReadResponse>('/api/notifications');
