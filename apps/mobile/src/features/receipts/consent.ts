import AsyncStorage from '@react-native-async-storage/async-storage';

// Permission to send receipt photos to Settlr and Anthropic, asked before the first scan. Kept per
// account on this device: signing out doesn't clear it, deleting the account does. The version in
// the key is the consent text's: raise it when the text changes in substance, and everyone is asked
// again.

const KEY_PREFIX = 'settlr.receipt-consent.v1.';

const known = new Map<string, boolean>();
const listeners = new Set<() => void>();

function set(userId: string, agreed: boolean): void {
  known.set(userId, agreed);
  for (const listener of listeners) listener();
}

export function subscribeReceiptConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What is known without reading the storage; null until loadReceiptConsent has run. */
export function receiptConsent(userId: string | null): boolean | null {
  return userId === null ? null : (known.get(userId) ?? null);
}

/** Whether this account agreed on this device. Anything unclear counts as "no". */
export async function loadReceiptConsent(userId: string | null): Promise<boolean> {
  if (userId === null) return false;
  const current = known.get(userId);
  if (current !== undefined) return current;
  const stored = await AsyncStorage.getItem(KEY_PREFIX + userId).catch(() => null);
  // Someone may have answered while the storage was read.
  if (!known.has(userId)) set(userId, stored !== null);
  return known.get(userId) ?? false;
}

/** Remembers the agreement. If it can't be stored it still holds until the app closes. */
export async function giveReceiptConsent(userId: string): Promise<void> {
  set(userId, true);
  await AsyncStorage.setItem(KEY_PREFIX + userId, new Date().toISOString()).catch(() => undefined);
}

/**
 * The next scan asks again. Also used when the account is deleted. Rejects when the stored
 * agreement couldn't be removed: it then still counts (it would be back after a restart anyway), so
 * the person sees that and can try again.
 */
export async function withdrawReceiptConsent(userId: string): Promise<void> {
  await AsyncStorage.removeItem(KEY_PREFIX + userId);
  set(userId, false);
}
