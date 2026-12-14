import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { type PermissionState, permissionState } from './ask-policy';
import { createChannels, tryNotifications } from './native';

// Whether this device may show notifications, shared by everything that depends on it.

let current: PermissionState = 'unknown';
const listeners = new Set<() => void>();

function set(next: PermissionState): void {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

export function subscribePermission(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reads the system's current answer. */
export async function readPermission(): Promise<PermissionState> {
  const answer = await tryNotifications('Reading the permission', (module) => module.getPermissionsAsync());
  if (answer) set(permissionState(answer, Platform.OS));
  return current;
}

/** Shows the system's own question, and returns what it's set to afterwards. */
export async function requestPermission(): Promise<PermissionState> {
  await createChannels();
  const answer = await tryNotifications('Asking for permission', (module) =>
    module.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } }),
  );
  if (answer) set(permissionState(answer, Platform.OS));
  return current;
}

let watching = false;

/** Keeps the state up to date: it can change in the system settings while the app is away. */
export function watchPermission(): void {
  if (watching) return;
  watching = true;
  void readPermission();
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void readPermission();
  });
}

export function useNotificationPermission(): PermissionState {
  return useSyncExternalStore(subscribePermission, () => current);
}
