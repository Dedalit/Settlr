import { markUpdateRequired } from '@/features/app-update/update-required';
import { accessTokens } from '@/features/auth/supabase';
import { appPlatform, appVersion } from '@/features/config/app-info';
import { env } from '@/features/config/env';

import { createApiClient } from './client';

/** The app's client for the Settlr API (the Worker). */
export const api = createApiClient({
  baseUrl: env.apiUrl,
  appVersion,
  platform: appPlatform,
  getAccessToken: accessTokens.get,
  refreshSession: accessTokens.refresh,
  onUpdateRequired: markUpdateRequired,
});
