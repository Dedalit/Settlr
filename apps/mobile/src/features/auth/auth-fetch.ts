// The fetch that supabase-js uses for Supabase Auth. It adds what auth-js lacks for a phone:
//
//   - A timeout. auth-js has none, so on a stalled connection a request could wait forever.
//   - Patience when refreshing the session. After a refresh that failed because of the connection,
//     auth-js answers every caller with that same failure for 60 seconds, even once the network is
//     back, and there's no way to ask it to try earlier. So such a failure isn't reported to it: the
//     refresh stays on its way, and is sent again until Supabase Auth really answers. auth-js runs
//     one refresh at a time, so there is never more than one of these.
//
// Nothing in here logs: requests and answers contain tokens.

export const AUTH_TIMEOUT_MS = 10_000;
/** Signing out waits at most this long for a refresh (the server is then told which session ended). */
export const ENDING_TIMEOUT_MS = 3_000;
/** Waits between attempts, at first as short as auth-js's own; the last one repeats. Coming online or to the foreground skips the wait. */
export const RETRY_DELAYS_MS = [200, 500, 1_000, 2_000, 4_000, 10_000];

type Fetch = typeof fetch;

export interface AuthFetchOptions {
  fetch: Fetch;
  /** False while the app is in the background: a refresh that failed isn't sent again until it's back. */
  isActive: () => boolean;
}

export interface AuthFetch {
  fetch: Fetch;
  /** The connection may be back: a refresh that is waiting to be sent again is sent now. */
  retryNow: () => void;
  /**
   * Runs `signOut` without letting it (or anything else) wait for a refresh that can't get through:
   * from now until it's done, a refresh gets one short attempt.
   */
  whileSigningOut: <T>(signOut: () => Promise<T>) => Promise<T>;
}

export function createAuthFetch({ fetch: doFetch, isActive }: AuthFetchOptions): AuthFetch {
  let ending = 0;
  /** Ends the current wait between two attempts. */
  let wake: (() => void) | null = null;
  /** Shortens the attempt that is on its way. */
  let hurry: (() => void) | null = null;

  /** One request, including its body, within the timeout. Rejects when there's no complete answer. */
  async function send(input: RequestInfo | URL, init: RequestInit | undefined, refresh: boolean): Promise<Answer> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, refresh && ending ? ENDING_TIMEOUT_MS : AUTH_TIMEOUT_MS);
    let endingTimer: ReturnType<typeof setTimeout> | undefined;
    const shorten = () => {
      endingTimer ??= setTimeout(abort, ENDING_TIMEOUT_MS);
    };
    if (refresh) hurry = shorten;
    try {
      const response = await doFetch(input, { ...init, signal: controller.signal });
      return { response, text: await response.text() };
    } finally {
      clearTimeout(timer);
      clearTimeout(endingTimer);
      if (hurry === shorten) hurry = null;
    }
  }

  function pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (wake === done) wake = null;
        resolve();
      };
      // In the background nothing happens when the time is up: retryNow() continues.
      const timer = setTimeout(() => isActive() && done(), ms);
      wake = done;
    });
  }

  async function refreshSession(input: RequestInfo | URL, init: RequestInit | undefined): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let wait = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]!;
      try {
        const answer = await send(input, init, true);
        if (isVerdict(answer)) return toResponse(answer);
        if (answer.response.status === 429) wait = RETRY_DELAYS_MS.at(-1)!;
      } catch {
        // No answer: offline, timed out, or the connection dropped.
      }
      if (ending) return GIVEN_UP;
      await pause(wait);
      if (ending) return GIVEN_UP;
    }
  }

  const retryNow = () => wake?.();

  return {
    async fetch(input, init) {
      if (isRefresh(input)) return refreshSession(input, init);
      const answer = await send(input, init, false);
      // Supabase Auth can be reached (e.g. the password was confirmed): so can the refresh.
      retryNow();
      return toResponse(answer);
    },

    retryNow,

    async whileSigningOut(signOut) {
      ending++;
      wake?.();
      hurry?.();
      try {
        return await signOut();
      } finally {
        ending--;
      }
    },
  };
}

interface Answer {
  response: Response;
  text: string;
}

function isRefresh(input: RequestInfo | URL): boolean {
  return String(input).includes('grant_type=refresh_token');
}

/**
 * Did Supabase Auth itself accept or refuse the refresh token? Server errors, rate limits and pages
 * from something in between (a hotel's Wi-Fi login, a proxy) say nothing about the session.
 */
function isVerdict({ response, text }: Answer): boolean {
  const { status, ok } = response;
  if (status >= 500 || status === 408 || status === 429) return false;
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body !== 'object' || body === null) return false;
    return !ok || 'access_token' in body;
  } catch {
    return false;
  }
}

/** What auth-js reads of a response, with the body that has already arrived. */
function toResponse({ response, text }: Answer): Response {
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    text: async () => text,
    json: async () => JSON.parse(text) as unknown,
  } as Response;
}

/**
 * The answer to a refresh that is given up because the person is signing out. It has to look like a
 * refusal: after a connection error auth-js would keep trying for another 25 seconds.
 */
const GIVEN_UP = toResponse({
  response: { ok: false, status: 400, statusText: '', headers: { get: () => null } } as unknown as Response,
  text: JSON.stringify({ error_code: 'session_expired', msg: 'Signed out before the session was refreshed' }),
});
