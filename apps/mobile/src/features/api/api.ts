import { markUpdateRequired } from '@/features/app-update/update-required';
import { supabase } from '@/features/auth/supabase';
import { appPlatform, appVersion } from '@/features/config/app-info';
import { env } from '@/features/config/env';

import { createApiClient } from './client';

/** The app's client for the Settlr API (the Worker). */
export const api = createApiClient({
  baseUrl: env.apiUrl,
  appVersion,
  platform: appPlatform,
  getAccessToken: async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  },
  refreshSession: async () => {
    const { data, error } = await supabase.auth.refreshSession();
    return error ? null : (data.session?.access_token ?? null);
  },
  onUpdateRequired: markUpdateRequired,
});
