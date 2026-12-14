import NetInfo from '@react-native-community/netinfo';
import { QueryClient, focusManager, onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { isApiError } from '@/features/api/errors';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Keeps screens readable offline for a while after they were last opened.
      gcTime: 30 * 60_000,
      retry: (failureCount, error) => (isApiError(error) && !error.retryable ? false : failureCount < 2),
    },
    mutations: {
      // Changes are never retried or replayed automatically. 'always' makes an offline change
      // fail right away instead of waiting and running later when the connection is back.
      retry: false,
      networkMode: 'always',
    },
  },
});

let managersStarted = false;

/** Connects TanStack Query to the app's foreground state and to the network state. */
export function startQueryManagers(): void {
  if (managersStarted) return;
  managersStarted = true;

  focusManager.setEventListener((setFocused) => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (Platform.OS !== 'web') setFocused(status === 'active');
    });
    return () => subscription.remove();
  });

  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      // null means "not known yet": treat it as online.
      setOnline(state.isConnected !== false && state.isInternetReachable !== false);
    }),
  );
}

function subscribeOnline(listener: () => void) {
  return onlineManager.subscribe(listener);
}

/** False while the device is offline. Cached data stays readable; changes are disabled. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => onlineManager.isOnline());
}
