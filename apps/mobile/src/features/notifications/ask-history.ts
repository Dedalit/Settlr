import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, Settings } from 'react-native';

import { type AskHistory, parseAskHistory, shouldAsk } from './ask-policy';
import { readPermission } from './permission';

// Kept on the device and not removed at sign-out: the permission belongs to the device too.
const KEY = 'settlr.notifications.ask.v1';

async function load(): Promise<AskHistory> {
  return parseAskHistory(await AsyncStorage.getItem(KEY));
}

// One at a time: both changes below can come within a moment of each other.
let queue: Promise<void> = Promise.resolve();

function update(change: (history: AskHistory) => AskHistory): Promise<void> {
  queue = queue
    .then(async () => AsyncStorage.setItem(KEY, JSON.stringify(change(await load()))))
    // Not stored: at worst the question comes back earlier.
    .catch(() => undefined);
  return queue;
}

/** Our sheet was shown. Counted then, so swiping it away is the same as "Not now". */
export function recordAsked(): Promise<void> {
  return update((history) => ({ ...history, count: history.count + 1, lastAt: Date.now() }));
}

/** The system's question was shown: it's never offered by itself again. */
export function recordSystemAsked(): Promise<void> {
  return update((history) => ({ ...history, systemAsked: true }));
}

/**
 * Maestro flows start the app with the launch argument `notificationAsk: "off"`, so the question
 * doesn't come up in the middle of a flow about something else (iOS; on Android Maestro allows
 * notifications when it starts the app).
 */
function turnedOffByTests(): boolean {
  return Platform.OS === 'ios' && Settings.get('notificationAsk') === 'off';
}

/** Whether to offer notifications now. */
export async function canAsk(): Promise<boolean> {
  try {
    if (turnedOffByTests()) return false;
    const [permission, history] = await Promise.all([readPermission(), load()]);
    return shouldAsk(permission, history, Date.now());
  } catch {
    return false;
  }
}
