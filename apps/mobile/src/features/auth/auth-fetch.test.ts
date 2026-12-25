import { AUTH_TIMEOUT_MS, ENDING_TIMEOUT_MS, createAuthFetch } from './auth-fetch';

const REFRESH = 'https://auth.example.com/auth/v1/token?grant_type=refresh_token';
const SIGN_IN = 'https://auth.example.com/auth/v1/token?grant_type=password';
const SESSION = { access_token: 'new', refresh_token: 'next' };

type Step = 'drop' | 'hang' | 'stall' | [status: number, body: unknown];

function response(status: number, text: () => Promise<string>): Response {
  return { ok: status < 300, status, statusText: '', headers: new Headers(), text } as unknown as Response;
}

/** Answers with the given steps in order; the last one repeats. */
function setup(...steps: Step[]) {
  let active = true;
  const send = jest.fn((_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const step = steps.length > 1 ? steps.shift()! : steps[0]!;
    const aborted = new Promise<never>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
    if (step === 'drop') return Promise.reject(new TypeError('Network request failed'));
    if (step === 'hang') return aborted;
    if (step === 'stall') return Promise.resolve(response(200, () => aborted));
    const [status, body] = step;
    return Promise.resolve(response(status, async () => (typeof body === 'string' ? body : JSON.stringify(body))));
  });
  const auth = createAuthFetch({ fetch: send as unknown as typeof fetch, isActive: () => active });
  return { ...auth, send, setActive: (value: boolean) => (active = value) };
}

/** What became of a promise so far. */
function track<T>(promise: Promise<T>) {
  const state: { value?: T; error?: unknown } = {};
  promise.then(
    (value) => (state.value = value),
    (error: unknown) => (state.error = error),
  );
  return state;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it.each(['hang', 'stall'] as const)('gives up on a request that doesn’t finish (%s)', async (step) => {
  const { fetch } = setup(step);
  const state = track(fetch(SIGN_IN));
  await jest.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS - 1);
  expect(state).toEqual({});
  await jest.advanceTimersByTimeAsync(1);
  expect(state.error).toBeInstanceOf(Error);
});

it.each<[string, Step]>([
  ['the connection drops', 'drop'],
  ['the answer never comes', 'hang'],
  ['the answer stops halfway', 'stall'],
  ['the server fails', [503, { msg: 'unavailable' }]],
  ['there are too many requests', [429, { msg: 'slow down' }]],
  ['a Wi-Fi login page answers', [200, '<html>Welcome</html>']],
  ['a proxy refuses', [403, '<html>Forbidden</html>']],
])('sends a refresh again when %s', async (_name, step) => {
  const { fetch, send } = setup(step, [200, SESSION]);
  const state = track(fetch(REFRESH));
  await jest.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS * 2);
  expect(send).toHaveBeenCalledTimes(2);
  await expect(state.value!.json()).resolves.toEqual(SESSION);
});

it('passes on a refused refresh token at once', async () => {
  const { fetch, send } = setup([400, { error_code: 'refresh_token_not_found' }]);
  const answer = await fetch(REFRESH);
  expect(answer.status).toBe(400);
  expect(send).toHaveBeenCalledTimes(1);
});

it('waits longer each time, up to 10 seconds', async () => {
  const { fetch, send } = setup('drop');
  void fetch(REFRESH);
  await jest.advanceTimersByTimeAsync(7_500);
  expect(send).toHaveBeenCalledTimes(5);
  await jest.advanceTimersByTimeAsync(60_000);
  expect(send).toHaveBeenCalledTimes(11);
});

it('sends a waiting refresh right away when the connection may be back', async () => {
  const { fetch, send, retryNow } = setup('drop');
  void fetch(REFRESH);
  await jest.advanceTimersByTimeAsync(8_000);
  const before = send.mock.calls.length;
  retryNow();
  await jest.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenCalledTimes(before + 1);
});

it('does nothing in the background until the app is back', async () => {
  const { fetch, send, retryNow, setActive } = setup('drop');
  void fetch(REFRESH);
  await jest.advanceTimersByTimeAsync(0);
  setActive(false);
  await jest.advanceTimersByTimeAsync(3_600_000);
  expect(send).toHaveBeenCalledTimes(1);
  setActive(true);
  retryNow();
  await jest.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenCalledTimes(2);
});

describe('signing out', () => {
  it('ends a refresh that is waiting to be sent again', async () => {
    const { fetch, whileSigningOut } = setup('drop');
    const refresh = track(fetch(REFRESH));
    await jest.advanceTimersByTimeAsync(8_000);
    void whileSigningOut(() => new Promise(() => undefined));
    await jest.advanceTimersByTimeAsync(0);
    expect(refresh.value?.status).toBe(400);
  });

  it('gives a refresh that is on its way, or only starts now, a short time', async () => {
    const { fetch, whileSigningOut, send } = setup('hang');
    const early = track(fetch(REFRESH));
    await jest.advanceTimersByTimeAsync(100);
    let late: ReturnType<typeof track<Response>> = {};
    void whileSigningOut(() => {
      late = track(fetch(REFRESH));
      return new Promise(() => undefined);
    });
    await jest.advanceTimersByTimeAsync(ENDING_TIMEOUT_MS);
    expect(early.value?.status).toBe(400);
    expect(late.value?.status).toBe(400);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('is patient again for the next person', async () => {
    const { fetch, whileSigningOut } = setup('drop', [200, SESSION]);
    await whileSigningOut(async () => undefined);
    const refresh = track(fetch(REFRESH));
    await jest.advanceTimersByTimeAsync(500);
    expect(refresh.value?.status).toBe(200);
  });
});
