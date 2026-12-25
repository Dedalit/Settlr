import { isAuthRetryableFetchError, type AuthError, type Session } from '@supabase/supabase-js';

import { ApiError, messageFor } from '@/features/api/errors';

import { usableToken } from './stored-session';

/** How long an API request waits for a refresh that is on its way, before failing like one offline. */
export const TOKEN_WAIT_MS = 10_000;
/** The same while the device says it's offline: just enough to read the session. */
export const TOKEN_WAIT_OFFLINE_MS = 1_000;

type Answer = { data: { session: Session | null }; error: AuthError | null };

export interface AccessTokenOptions {
  auth: { getSession: () => Promise<Answer>; refreshSession: () => Promise<Answer> };
  readStoredSession: () => Promise<Session | null>;
  isOnline: () => boolean;
  now?: () => number;
}

/**
 * The access token for API requests. A request is never sent with an expired token: it waits for the
 * refresh, and fails with a `network` error when that takes too long. The refresh itself continues.
 */
export function createAccessTokens({ auth, readStoredSession, isOnline, now = Date.now }: AccessTokenOptions) {
  let missed = false;

  function networkError(cause?: unknown): ApiError {
    missed = true;
    return new ApiError('network', null, messageFor('network', null), { cause });
  }

  async function atMost(work: Promise<Answer>): Promise<Answer> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(networkError()), isOnline() ? TOKEN_WAIT_MS : TOKEN_WAIT_OFFLINE_MS);
    });
    try {
      return await Promise.race([work, tooLong]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** Null when nobody is signed in. */
    async get(): Promise<string | null> {
      // A token that still works doesn't wait for anything, also when it's about to be refreshed.
      const token = usableToken(await readStoredSession().catch(() => null), now());
      if (token) return token;
      const { data, error } = await atMost(auth.getSession());
      if (data.session) return data.session.access_token;
      if (!error) return null;
      if (isAuthRetryableFetchError(error)) throw networkError(error);
      // The session was refused, or ended meanwhile: the app is signing out.
      throw new ApiError('unauthorized', null, messageFor('unauthorized', null), { cause: error });
    },

    /** After the API refused the token. Null when the session can't be refreshed anymore. */
    async refresh(): Promise<string | null> {
      const { data, error } = await atMost(auth.refreshSession());
      if (error && isAuthRetryableFetchError(error)) throw networkError(error);
      return error ? null : (data.session?.access_token ?? null);
    },

    /** Did requests fail for want of a token since the last time this was asked? */
    takeMissed(): boolean {
      const result = missed;
      missed = false;
      return result;
    },
  };
}
