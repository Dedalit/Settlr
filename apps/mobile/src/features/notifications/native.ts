import type * as ExpoNotifications from 'expo-notifications';
import { Platform } from 'react-native';

// The only way the app reaches expo-notifications. It runs at start-up, so nothing in it may ever
// stop the app: a missing or failing module only means no notifications.

type Module = typeof ExpoNotifications;

let loaded: Module | null | undefined;

/** expo-notifications, or null if it can't be used. */
export function notificationsModule(): Module | null {
  if (loaded === undefined) {
    try {
      // Loading it runs native code, which an import at the top couldn't catch.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = require('expo-notifications') as Module;
    } catch (error) {
      loaded = null;
      logQuietly("couldn't be loaded", error);
    }
  }
  return loaded;
}

/** For developers only, and only the error's code: messages can contain the push token. */
export function logQuietly(what: string, error?: unknown): void {
  if (!__DEV__) return;
  const code = typeof error === 'object' && error !== null && 'code' in error ? ` (${String(error.code)})` : '';
  console.log(`[notifications] ${what}${code}`);
}

/** Calls expo-notifications; null if that fails. */
export async function tryNotifications<T>(what: string, call: (module: Module) => T | Promise<T>): Promise<T | null> {
  const module = notificationsModule();
  if (!module) return null;
  try {
    return await call(module);
  } catch (error) {
    logQuietly(`${what} failed`, error);
    return null;
  }
}

/**
 * Android's notification categories, under the names people see in the system settings. The ids are
 * the ones the API sends (src/lib/push.ts). Needed before asking for permission or a token.
 */
export async function createChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await tryNotifications('Creating channels', async (module) => {
    const { HIGH } = module.AndroidImportance;
    await module.setNotificationChannelAsync('expenses', { name: 'Expenses', importance: HIGH });
    await module.setNotificationChannelAsync('social', { name: 'Friend requests and invites', importance: HIGH });
  });
}

/** The number on the app's icon. Does nothing while notifications aren't allowed. */
export function setBadge(count: number): Promise<unknown> {
  return tryNotifications('Setting the badge', (module) => module.setBadgeCountAsync(count));
}

/** Removes the app's notifications from the lock screen and notification list. */
export function clearDelivered(): Promise<unknown> {
  return tryNotifications('Clearing notifications', (module) => module.dismissAllNotificationsAsync());
}
