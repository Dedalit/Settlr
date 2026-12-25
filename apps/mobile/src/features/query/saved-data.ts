import type { QueryKey, UseQueryResult } from '@tanstack/react-query';
import { AppState } from 'react-native';

import { queryKeys } from '@/features/api/endpoints';
import { encryptedStorage } from '@/features/auth/encrypted-storage';
import { appVersion } from '@/features/config/app-info';

import { queryClient } from './query-client';
import { type SavePolicy, createSavedQueries } from './saved-queries';

const LISTS: readonly QueryKey[] = [
  queryKeys.account,
  queryKeys.dashboard,
  queryKeys.balancesSummary,
  queryKeys.activity,
  queryKeys.friends,
  queryKeys.groupList,
  queryKeys.groupInvites,
];

const isKey = (key: QueryKey, other: QueryKey) =>
  key.length === other.length && other.every((part, index) => part === key[index]);

/**
 * What is saved: what the four tabs show, then group and friend pages that aren't large. Nothing else
 * is (searches, notifications, a group's pending invites), and new queries have to be added here.
 */
export function savePolicy(key: QueryKey): SavePolicy | null {
  if (LISTS.some((list) => isKey(key, list))) return { priority: 0, maxCharacters: 50_000 };
  const id = key[key.length - 1];
  if (typeof id === 'number' && (isKey(key, queryKeys.group(id)) || isKey(key, queryKeys.friend(id)))) {
    return { priority: 1, maxCharacters: 32_000 };
  }
  return null;
}

/** The signed-in person's data on this device. AuthProvider starts and ends it. */
export const savedData = createSavedQueries({
  client: queryClient,
  storage: encryptedStorage,
  appVersion,
  policy: savePolicy,
});

AppState.addEventListener('change', (state) => {
  if (state !== 'active') void savedData.flush();
});

/**
 * For forms about money: the query without data that is still from an earlier run of the app, so the
 * form waits for the current balances and members like it does when nothing was saved.
 */
export function withoutRestored<T>(queryKey: QueryKey, query: UseQueryResult<T>) {
  const { data, dataUpdatedAt, error, status, fetchStatus, isFetching, refetch } = query;
  const restored = data !== undefined && savedData.isRestored(queryKey, dataUpdatedAt);
  return {
    data: restored ? undefined : data,
    error,
    status: restored && status === 'success' ? ('pending' as const) : status,
    fetchStatus,
    isFetching,
    refetch,
  };
}
