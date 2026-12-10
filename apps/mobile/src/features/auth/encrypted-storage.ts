import AsyncStorage from '@react-native-async-storage/async-storage';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { utf8Decode, utf8Encode } from './utf8';

// Storage for the Supabase session. The session JSON is too large for SecureStore, so it is
// encrypted with AES-256-GCM and kept in AsyncStorage; only the key lives in SecureStore
// (Keychain / Android Keystore, never in backups). If the key is missing (e.g. data restored
// from a backup on another device), the stored session can't be read and is dropped.

const KEY_NAME = 'settlr.session-key.v1';
const ITEM_PREFIX = 'settlr.enc.';

let cachedKey: AESEncryptionKey | null = null;
let keyQueue: Promise<unknown> = Promise.resolve();

// Key operations run one at a time, so two writes can't each create a different key.
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = keyQueue.then(task, task);
  keyQueue = run.catch(() => undefined);
  return run;
}

function loadKey(create: boolean): Promise<AESEncryptionKey | null> {
  return serialized(async () => {
    if (cachedKey) return cachedKey;
    const stored = await SecureStore.getItemAsync(KEY_NAME);
    if (stored) {
      cachedKey = (await AESEncryptionKey.import(stored, 'hex')) as AESEncryptionKey;
      return cachedKey;
    }
    if (!create) return null;
    const created = (await AESEncryptionKey.generate(256)) as AESEncryptionKey;
    await SecureStore.setItemAsync(KEY_NAME, await created.encoded('hex'), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    cachedKey = created;
    return created;
  });
}

export const encryptedStorage = {
  async getItem(name: string): Promise<string | null> {
    const sealed = await AsyncStorage.getItem(ITEM_PREFIX + name);
    if (sealed === null) return null;
    try {
      const key = await loadKey(false);
      if (!key) throw new Error('Missing key');
      const bytes = await aesDecryptAsync(AESSealedData.fromCombined(sealed), key);
      return utf8Decode(bytes);
    } catch {
      await AsyncStorage.removeItem(ITEM_PREFIX + name);
      return null;
    }
  },

  async setItem(name: string, value: string): Promise<void> {
    const key = await loadKey(true);
    if (!key) throw new Error('Could not create the storage key');
    const sealed = await aesEncryptAsync(utf8Encode(value), key);
    await AsyncStorage.setItem(ITEM_PREFIX + name, await sealed.combined('base64'));
  },

  async removeItem(name: string): Promise<void> {
    await AsyncStorage.removeItem(ITEM_PREFIX + name);
  },
};

/** Removes every encrypted item and the key (used at sign-out). */
export async function clearEncryptedStorage(): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(ITEM_PREFIX));
  if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  await serialized(async () => {
    cachedKey = null;
    await SecureStore.deleteItemAsync(KEY_NAME);
  });
}
