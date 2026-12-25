import type { Session } from '@supabase/supabase-js';

/**
 * The key supabase-js uses by default, now set explicitly (its `storageKey` option) so the app can
 * read the session too. It must stay the same: another key would sign everyone out.
 */
export function sessionStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

/**
 * The session as supabase-js stores it: a `Session` as JSON. That isn't a documented format, but
 * supabase-js has no way to get an expired session without refreshing it first. Anything
 * unexpected gives null, and the app then asks supabase-js and waits for its answer.
 */
export function parseStoredSession(text: string | null): Session | null {
  try {
    const value: unknown = text ? JSON.parse(text) : null;
    if (typeof value !== 'object' || value === null) return null;
    const { access_token, refresh_token, expires_at, user } = value as Partial<Session>;
    if (!access_token || typeof access_token !== 'string') return null;
    if (!refresh_token || typeof refresh_token !== 'string') return null;
    if (typeof expires_at !== 'number' || typeof user?.id !== 'string' || !user.id) return null;
    return value as Session;
  } catch {
    return null;
  }
}

/** The access token if the API will still accept it by the time a request arrives. */
export function usableToken(session: Session | null, now: number): string | null {
  return session?.expires_at && session.expires_at * 1000 - now > 10_000 ? session.access_token : null;
}
