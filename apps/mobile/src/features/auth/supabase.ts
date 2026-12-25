import { createClient } from '@supabase/supabase-js';
import { onlineManager } from '@tanstack/react-query';
import { AppState } from 'react-native';

import { env } from '@/features/config/env';

import { createAccessTokens } from './access-token';
import { createAuthFetch } from './auth-fetch';
import { encryptedStorage } from './encrypted-storage';
import { parseStoredSession, sessionStorageKey } from './stored-session';

const storageKey = sessionStorageKey(env.supabaseUrl);

/** Timeouts for Supabase Auth, and refreshes that survive a bad connection. */
export const authFetch = createAuthFetch({
  fetch: (input, init) => fetch(input, init),
  isActive: () => AppState.currentState !== 'background',
});

// The only Supabase client in the app. It is used for Auth only: data goes through the API.
// supabase-js is the only thing that refreshes tokens (autoRefreshToken, started and stopped
// with the app's foreground state in AuthProvider).
export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  global: { fetch: authFetch.fetch },
  auth: {
    storage: encryptedStorage,
    storageKey,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/** The session on this device, expired or not, without refreshing it. */
export const readStoredSession = async () => parseStoredSession(await encryptedStorage.getItem(storageKey));

export const accessTokens = createAccessTokens({
  auth: supabase.auth,
  readStoredSession,
  isOnline: () => onlineManager.isOnline(),
});
