import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

import { api } from '@/features/api/api';
import { appPlatform } from '@/features/config/app-info';

import { createDeviceRegistration, parseStoredToken } from './device-registration';
import { clearDelivered, createChannels, logQuietly, notificationsModule, setBadge, tryNotifications } from './native';
import { readPermission, subscribePermission } from './permission';

// This device's push token: sent to the API while someone is signed in, taken back at sign-out.

const KEY = 'settlr.notifications.token.v1';
const TOKENS_PATH = '/api/push/tokens';

/** The system's token behind the last Expo token, to tell real changes from repeats. */
let lastDeviceToken: string | null = null;

function projectId(): string | null {
  const id: unknown = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  return typeof id === 'string' && id ? id : null;
}

async function getToken(changed: unknown): Promise<string | null> {
  const id = projectId();
  const module = notificationsModule();
  if (!module) return null;
  if (!id) {
    logQuietly('No EAS project id in the app config yet, so this device gets no push notifications');
    return null;
  }
  try {
    await createChannels();
    const devicePushToken = (changed as Awaited<ReturnType<typeof module.getDevicePushTokenAsync>> | undefined) ??
      (await module.getDevicePushTokenAsync());
    lastDeviceToken = JSON.stringify(devicePushToken.data);
    return (await module.getExpoPushTokenAsync({ projectId: id, devicePushToken })).data;
  } catch (error) {
    // Simulators, offline, Expo unreachable: tried again at the next start.
    logQuietly("Couldn't get a push token", error);
    return null;
  }
}

const registration = createDeviceRegistration({
  permission: readPermission,
  getToken,
  send: (token, signal) => api.post(TOKENS_PATH, { token, platform: appPlatform }, { signal }),
  remove: (token, signal) => api.request(TOKENS_PATH, { method: 'DELETE', body: { token }, signal }),
  stopPushes: async () => {
    // Also the automatic renewal at the next start, which would turn them on again.
    await tryNotifications('Stopping renewal', (module) => module.setAutoServerRegistrationEnabledAsync(false));
    await tryNotifications('Stopping pushes', (module) => module.unregisterForNotificationsAsync());
  },
  load: async () => parseStoredToken(await AsyncStorage.getItem(KEY)),
  save: (stored) => (stored ? AsyncStorage.setItem(KEY, JSON.stringify(stored)) : AsyncStorage.removeItem(KEY)),
  now: () => Date.now(),
});

async function tidyUp(): Promise<void> {
  await Promise.all([clearDelivered(), setBadge(0)]);
}

export const deviceNotifications = {
  /** Someone is signed in: this device gets their notifications, once they're allowed. */
  signedIn: (userId: string) => registration.signedIn(userId),

  /** Call before signing out. Never fails, and takes 4 seconds at most. */
  async signOut(): Promise<void> {
    await registration.signOut();
    void tidyUp();
  },

  /** The session ended without signing out, or there is none. */
  async sessionEnded(): Promise<void> {
    await registration.sessionEnded();
    await tidyUp();
  },

  /** Starts listening for new tokens and for notifications being allowed. */
  watch(): void {
    subscribePermission(() => void registration.check());
    void tryNotifications('Listening for new tokens', (module) =>
      module.addPushTokenListener((deviceToken) => {
        // Also called for the token the app just asked for itself.
        const data = JSON.stringify(deviceToken.data);
        if (lastDeviceToken === null || data === lastDeviceToken) return;
        void registration.tokenChanged(deviceToken);
      }),
    );
  },
};
