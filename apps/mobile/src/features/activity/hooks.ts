import type { NotificationsResponse } from '@settlr/api-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo } from 'react';

import { fetchActivity, queryKeys } from '@/features/api/endpoints';
import { useGroups } from '@/features/groups/hooks';
import { useIsOnline } from '@/features/query/query-client';

import { fetchNotifications, markNotificationsRead, notificationKeys } from './api';
import { type ActivityEntry, toActivityEntries } from './model';

/** How often the unread count is checked while the app is open (it also refreshes on foreground). */
const NOTIFICATIONS_REFRESH_MS = 60_000;

/** Your notifications and how many are unread (GET /api/notifications). */
export function useNotifications() {
  return useQuery({
    queryKey: notificationKeys.all,
    queryFn: ({ signal }) => fetchNotifications(signal),
    refetchInterval: NOTIFICATIONS_REFRESH_MS,
  });
}

const selectUnread = (response: NotificationsResponse) => Math.max(0, response.unread);

/** The number of unread notifications, for the Activity tab's badge. 0 while it loads. */
export function useUnreadCount(): number {
  const { data } = useQuery({
    queryKey: notificationKeys.all,
    queryFn: ({ signal }) => fetchNotifications(signal),
    refetchInterval: NOTIFICATIONS_REFRESH_MS,
    select: selectUnread,
  });
  return data ?? 0;
}

/**
 * The activity feed (GET /api/activity) as entries, newest first, with links to the group or
 * friend they're about. Your notifications and groups are only needed for the links when the API
 * doesn't send the ids (see entryLink).
 * `query` is the feed's own query, for the loading, offline and error states.
 */
export function useActivityFeed() {
  const query = useQuery({
    queryKey: queryKeys.activity,
    queryFn: ({ signal }) => fetchActivity(signal),
  });
  const notifications = useNotifications();
  const groups = useGroups();
  const { refetch: refetchActivity } = query;
  const { refetch: refetchNotifications } = notifications;
  const { refetch: refetchGroups } = groups;

  const entries = useMemo<ActivityEntry[] | undefined>(
    () =>
      query.data
        ? toActivityEntries(query.data, { notifications: notifications.data?.notifications, groups: groups.data })
        : undefined,
    [query.data, notifications.data, groups.data],
  );

  const refetch = useCallback(
    () => Promise.all([refetchActivity(), refetchNotifications(), refetchGroups()]),
    [refetchActivity, refetchNotifications, refetchGroups],
  );

  return { query, entries, refetch };
}

/** Marks every notification as read, and clears the badge right away when that worked. */
export function useMarkNotificationsRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: markNotificationsRead,
    onSuccess: () => {
      client.setQueryData<NotificationsResponse>(notificationKeys.all, (old) =>
        old ? { unread: 0, notifications: old.notifications.map((item) => ({ ...item, read: true })) } : old,
      );
    },
  });
}

/**
 * While `viewing` (the Activity tab is on screen), marks your notifications as read whenever
 * some are unread: when the tab opens, and when new ones arrive while you look at it.
 */
export function useMarkReadWhileViewing(viewing: boolean) {
  const unread = useUnreadCount();
  const online = useIsOnline();
  const { mutate, isPending } = useMarkNotificationsRead();
  useEffect(() => {
    if (viewing && online && unread > 0 && !isPending) mutate();
    // isPending is left out on purpose: a failed attempt isn't repeated until something changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewing, online, unread, mutate]);
}
