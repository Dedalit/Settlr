// Public configuration, inlined at build time from EXPO_PUBLIC_* variables (.env, .env.local).
// Each variable must be read as `process.env.EXPO_PUBLIC_NAME` literally for Expo to inline it.

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing ${name}. Add it to apps/mobile/.env (see .env for the expected keys).`);
  }
  return value;
}

export const env = {
  supabaseUrl: required('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabasePublishableKey: required(
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  ),
  apiUrl: (process.env.EXPO_PUBLIC_API_URL || 'https://settlr.dedalit.workers.dev').replace(/\/+$/, ''),
} as const;
