/* How the app follows a session, with the real supabase-js and a fake server: these break when an
   update of supabase-js changes its storage format, its events or how it deals with a failed refresh. */
import { createClient, type Session } from '@supabase/supabase-js';

import { createAccessTokens, TOKEN_WAIT_MS } from './access-token';
import { createAuthFetch } from './auth-fetch';
import { endLocalSession } from './end-session';
import { parseStoredSession, sessionStorageKey } from './stored-session';
import { LOAD_TIMEOUT_MS, watchSession } from './watch-session';

const URL_ = 'https://project.supabase.co';
const KEY = sessionStorageKey(URL_);
const NOW = Date.UTC(2026, 11, 25, 12);

/** `lost`: the server does its work, but the answer never arrives. */
type Server = 'ok' | 'offline' | 'hang' | 'refuse' | 'down' | 'busy' | 'portal' | 'lost';

/** A token with the claims auth-js reads. */
function jwt(person: string, n: number): string {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: person, n, exp: 4e9 })}.${part('x')}`;
}

function session(person: string, expiresIn: number, n = 0): Session {
  return {
    access_token: jwt(person, n),
    refresh_token: `refresh-${person}-${n}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user: { id: person, email: `${person}@example.test`, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
  };
}

const cleanups: (() => void)[] = [];

function start(stored: string | null, server: Server) {
  const store = new Map<string, string>(stored === null ? [] : [[KEY, stored]]);
  const net = { server };
  const requests: string[] = [];
  /** The number of each person's refresh token that is valid now. */
  const active = new Map<string, number>();

  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    requests.push(url.replace(`${URL_}/auth/v1`, ''));
    if (net.server === 'offline') throw new TypeError('Network request failed');
    if (net.server === 'hang') {
      return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    const answer = (status: number, body: unknown) =>
      ({ ok: status < 300, status, statusText: '', headers: new Headers(), text: async () => JSON.stringify(body) }) as Response;
    if (net.server === 'portal') {
      return { ok: true, status: 200, statusText: '', headers: new Headers(), text: async () => '<html>Log in</html>' } as Response;
    }
    if (net.server === 'busy') return answer(429, { error_code: 'over_request_rate_limit', msg: 'Slow down' });
    if (net.server === 'down') return answer(503, { msg: 'down' });
    const body = JSON.parse(String(init?.body ?? '{}')) as { refresh_token?: string; email?: string };
    if (url.includes('refresh_token')) {
      const refused = () => answer(400, { error_code: 'refresh_token_not_found', msg: 'Not found' });
      if (net.server === 'refuse') return refused();
      // Supabase's rule: a token works once, and the one before the current one gives the current
      // one again, for when an answer got lost. (https://supabase.com/docs/guides/auth/sessions)
      const [, person = '', used] = body.refresh_token!.split('-');
      const current = active.get(person) ?? 0;
      if (Number(used) !== current && Number(used) !== current - 1) return refused();
      const next = Number(used) + 1;
      active.set(person, next);
      if (net.server === 'lost') throw new TypeError('Network connection lost');
      return answer(200, session(person, 3600, next));
    }
    if (url.includes('grant_type=password')) return answer(200, session(body.email!.split('@')[0]!, 3600));
    return answer(204, {});
  };

  const authFetch = createAuthFetch({ fetch: send as typeof fetch, isActive: () => true });
  const client = createClient(URL_, 'key', {
    global: { fetch: authFetch.fetch },
    auth: {
      storage: {
        getItem: async (key: string) => store.get(key) ?? null,
        setItem: async (key: string, value: string) => void store.set(key, value),
        removeItem: async (key: string) => void store.delete(key),
      },
      storageKey: KEY,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  const readStoredSession = async () => parseStoredSession(store.get(KEY) ?? null);
  const tokens = createAccessTokens({ auth: client.auth, readStoredSession, isOnline: () => true });

  const seen = { person: undefined as string | null | undefined, loaded: false, nobody: 0, signedOut: 0, token: 0 };
  /** Everyone the app was open for, in order. */
  const people: (string | null)[] = [];
  const stop = watchSession({
    auth: client.auth,
    readStoredSession,
    onSession: (next) => {
      seen.person = next?.user.id ?? null;
      if (people.at(-1) !== seen.person) people.push(seen.person);
    },
    onLoaded: () => (seen.loaded = true),
    onNobody: () => seen.nobody++,
    onSignedOut: () => seen.signedOut++,
    onToken: () => seen.token++,
  });
  cleanups.push(stop, () => void client.auth.stopAutoRefresh());
  const signOut = () => authFetch.whileSigningOut(() => endLocalSession(client.auth));
  const refreshRequests = () => requests.filter((url) => url.includes('refresh_token')).length;
  return { client, store, net, seen, people, tokens, authFetch, signOut, refreshRequests };
}

const expired = (person = 'alice') => JSON.stringify(session(person, -60));
const settle = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const outcome = (promise: Promise<unknown>) => promise.then((value) => value, (error: { code: string }) => error.code);

let logged: jest.SpyInstance[];
beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  logged = (['log', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level).mockImplementation(() => undefined));
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  const text = logged.flatMap((spy) => spy.mock.calls as unknown[][]).map((call) => call.map(String).join(' ')).join('\n');
  logged.forEach((spy) => spy.mockRestore());
  jest.useRealTimers();
  expect(text).not.toMatch(/refresh-\w+-\d|eyJ/);
});

it('uses the storage key supabase-js would use, so nobody is signed out by an update', () => {
  const { auth } = createClient(URL_, 'key', { auth: { persistSession: false, autoRefreshToken: false } });
  expect(KEY).toBe((auth as unknown as { storageKey: string }).storageKey);
});

it('can read a session that supabase-js stored', async () => {
  const { client, store } = start(null, 'ok');
  await client.auth.signInWithPassword({ email: 'alice@example.test', password: 'x' });
  expect(parseStoredSession(store.get(KEY)!)).toMatchObject({ refresh_token: 'refresh-alice-0', user: { id: 'alice' } });
});

it.each<Server>(['offline', 'hang', 'down', 'busy', 'portal'])('opens with an expired session and stays open (%s)', async (server) => {
  const { seen, people, store } = start(expired(), server);
  await settle();
  expect(seen).toMatchObject({ person: 'alice', loaded: true });
  await settle(5 * 60_000);
  expect(people).toEqual(['alice']);
  expect(store.has(KEY)).toBe(true);
});

it('gets a new token as soon as the connection is back, without a cooldown', async () => {
  const { net, seen, authFetch, tokens } = start(expired(), 'offline');
  await settle(31_000);
  const waiting = outcome(tokens.get());
  net.server = 'ok';
  authFetch.retryNow();
  await settle();
  expect(await waiting).toBe(jwt('alice', 1));
  expect(seen.token).toBe(1);
});

it('keeps the session when the server renewed it but the answer got lost', async () => {
  const { net, seen, people, tokens } = start(expired(), 'lost');
  await settle(25_000);
  net.server = 'ok';
  await settle(10_000);
  expect(people).toEqual(['alice']);
  expect(seen.signedOut).toBe(0);
  expect(await tokens.get()).toBe(jwt('alice', 1));
});

it('never gives out an expired token: requests fail as offline, and that is remembered once', async () => {
  const { tokens } = start(expired(), 'offline');
  const request = outcome(tokens.get());
  await settle(TOKEN_WAIT_MS);
  expect(await request).toBe('network');
  expect([tokens.takeMissed(), tokens.takeMissed()]).toEqual([true, false]);
});

it('reports a refresh after a 401 that can’t get through as offline too', async () => {
  const { tokens } = start(JSON.stringify(session('alice', 3600)), 'offline');
  await settle();
  const refresh = outcome(tokens.refresh());
  await settle(TOKEN_WAIT_MS);
  expect(await refresh).toBe('network');
});

it('keeps using a token that still works while it can’t be refreshed', async () => {
  const { tokens } = start(JSON.stringify(session('alice', 60)), 'hang');
  expect(await outcome(tokens.get())).toBe(jwt('alice', 0));
});

it('refreshes once for ten requests at the same time', async () => {
  const { tokens, refreshRequests } = start(expired(), 'ok');
  const all = Promise.all(Array.from({ length: 10 }, () => tokens.get()));
  await settle();
  expect(new Set(await all)).toEqual(new Set([jwt('alice', 1)]));
  expect(refreshRequests()).toBe(1);
});

it('signs out when Supabase refuses the session', async () => {
  const { seen, store, tokens, refreshRequests } = start(expired(), 'refuse');
  const request = outcome(tokens.get());
  await settle();
  expect(seen).toMatchObject({ person: null, loaded: true, signedOut: 1 });
  expect(store.has(KEY)).toBe(false);
  expect([null, 'unauthorized']).toContain(await request);
  expect(refreshRequests()).toBe(1);
});

it('signs out when Supabase refuses the session after an outage', async () => {
  const { net, seen } = start(expired(), 'offline');
  await settle(20_000);
  net.server = 'refuse';
  await settle(10_000);
  expect(seen).toMatchObject({ person: null, signedOut: 1 });
});

it.each<[string, string | null]>([
  ['nothing', null],
  ['something unreadable', '{"access_token":'],
  ['something else', '{"hello":1}'],
])('starts signed out with %s stored', async (_name, stored) => {
  const { seen, tokens } = start(stored, 'offline');
  await settle();
  expect(seen).toMatchObject({ person: null, loaded: true });
  expect(await tokens.get()).toBeNull();
});

it('doesn’t wait forever for a session only supabase-js can use', async () => {
  const { seen } = start(JSON.stringify({ ...session('alice', -60), user: undefined }), 'hang');
  await settle(LOAD_TIMEOUT_MS - 1);
  expect(seen.loaded).toBe(false);
  await settle(1);
  expect(seen.loaded).toBe(true);
});

it.each<[Server, number]>([
  ['offline', 0],
  ['hang', 3_000],
])('signs out with an expired session (%s), and the next person only sees their own', async (server, ms) => {
  const { client, net, seen, people, store, signOut, tokens } = start(expired(), server);
  await settle(1_000);
  const done = jest.fn();
  void signOut().then(done);
  await settle(ms);
  expect(done).toHaveBeenCalled();
  expect(seen.person).toBeNull();
  expect(seen.signedOut).toBeGreaterThan(0);
  expect(store.size).toBe(0);

  net.server = 'ok';
  await client.auth.signInWithPassword({ email: 'bob@example.test', password: 'x' });
  expect(await tokens.get()).toBe(jwt('bob', 0));
  await settle(5 * 60_000);
  expect(people).toEqual(['alice', null, 'bob']);
});
