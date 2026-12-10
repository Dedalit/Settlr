import { createClient, processLock } from '@supabase/supabase-js';

import { env } from '@/features/config/env';

import { encryptedStorage } from './encrypted-storage';

// The only Supabase client in the app. It is used for Auth only: data goes through the API.
// supabase-js is the only thing that refreshes tokens (autoRefreshToken, started and stopped
// with the app's foreground state in AuthProvider).
export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  auth: {
    storage: encryptedStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    lock: processLock,
  },
});
