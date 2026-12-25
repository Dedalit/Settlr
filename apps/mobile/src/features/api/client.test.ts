import { createApiClient, type ApiClientOptions } from './client';
import { ApiError } from './errors';

type FetchCall = { url: string; init: RequestInit };

function jsonResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A fake fetch that answers from a queue of handlers and records every call. */
function fakeFetch(...handlers: ((call: FetchCall) => Response | Promise<Response>)[]) {
  const calls: FetchCall[] = [];
  const fn = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    const handler = handlers.shift();
    if (!handler) throw new Error(`Unexpected request to ${call.url}`);
    return handler(call);
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

/** Like fetch with a server that never answers: settles only when the request is aborted. */
function hangUntilAborted(init: RequestInit): Promise<Response> {
  return new Promise<Response>((_, reject) => {
    if (init.signal?.aborted) reject(new Error('aborted'));
    init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
  });
}

function header(call: FetchCall | undefined, name: string): string | undefined {
  return (call?.init.headers as Record<string, string> | undefined)?.[name];
}

function setup(overrides: Partial<ApiClientOptions> & { fetch: typeof fetch }) {
  let token: string | null = 'token-1';
  const refreshSession = jest.fn(async () => {
    token = 'token-2';
    return token;
  });
  const onUpdateRequired = jest.fn();
  const client = createApiClient({
    baseUrl: 'https://api.example.com/',
    appVersion: '1.2.3',
    platform: 'ios',
    getAccessToken: async () => token,
    refreshSession,
    onUpdateRequired,
    ...overrides,
  });
  return {
    client,
    refreshSession,
    onUpdateRequired,
    setToken: (value: string | null) => {
      token = value;
    },
  };
}

async function catchError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('Expected the request to fail');
}

describe('createApiClient', () => {
  it('sends the token, app version, platform and JSON body', async () => {
    const { fetch, calls } = fakeFetch(() => jsonResponse(200, { success: true, expenseId: 7 }));
    const { client } = setup({ fetch });

    const result = await client.post<{ expenseId: number }>('/api/expenses', { amount: 12.5 });

    expect(result.expenseId).toBe(7);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.example.com/api/expenses');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.body).toBe('{"amount":12.5}');
    expect(header(calls[0], 'Authorization')).toBe('Bearer token-1');
    expect(header(calls[0], 'X-Settlr-App-Version')).toBe('1.2.3');
    expect(header(calls[0], 'X-Settlr-Platform')).toBe('ios');
    expect(header(calls[0], 'Content-Type')).toBe('application/json');
  });

  describe('with a FormData body', () => {
    function photoForm() {
      const form = new FormData();
      form.append('image', 'photo');
      return form;
    }

    it('sends it as it is, with the usual headers but no Content-Type', async () => {
      const { fetch, calls } = fakeFetch(() => jsonResponse(200, { success: true }));
      const { client } = setup({ fetch });
      const form = photoForm();

      await client.post('/api/receipts/scan', form);

      expect(calls[0]!.init.method).toBe('POST');
      expect(calls[0]!.init.body).toBe(form);
      expect(header(calls[0], 'Content-Type')).toBeUndefined();
      expect(header(calls[0], 'Authorization')).toBe('Bearer token-1');
      expect(header(calls[0], 'X-Settlr-App-Version')).toBe('1.2.3');
      expect(header(calls[0], 'X-Settlr-Platform')).toBe('ios');
    });

    it('sends it again, with the new token, after a 401', async () => {
      const { fetch, calls } = fakeFetch(
        () => jsonResponse(401, { success: false, code: 'unauthorized', message: 'Expired' }),
        () => jsonResponse(200, { success: true }),
      );
      const { client, refreshSession } = setup({ fetch });
      const form = photoForm();

      await client.post('/api/receipts/scan', form);

      expect(refreshSession).toHaveBeenCalledTimes(1);
      expect(calls.map((call) => call.init.body)).toEqual([form, form]);
      expect(calls[1]!.init.body).toBe(form);
      expect(header(calls[1], 'Content-Type')).toBeUndefined();
      expect(header(calls[1], 'Authorization')).toBe('Bearer token-2');
    });

    it('can have its own timeout and be cancelled', async () => {
      const { fetch } = fakeFetch(
        ({ init }) => hangUntilAborted(init),
        ({ init }) => hangUntilAborted(init),
      );
      const { client } = setup({ fetch, timeoutMs: 60_000 });
      await expect(catchError(client.post('/api/receipts/scan', photoForm(), { timeoutMs: 20 }))).resolves.toMatchObject({
        code: 'timeout',
      });

      const controller = new AbortController();
      const result = catchError(client.post('/api/receipts/scan', photoForm(), { signal: controller.signal }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      controller.abort();
      await expect(result).resolves.toMatchObject({ code: 'aborted' });
    });
  });

  it('sends no Authorization header when signed out', async () => {
    const { fetch, calls } = fakeFetch(() => jsonResponse(200, { ok: 1 }));
    const { client, setToken } = setup({ fetch });
    setToken(null);
    await client.get('/api/app/config');
    expect(header(calls[0], 'Authorization')).toBeUndefined();
  });

  it('on 401 refreshes the session once and retries with the new token', async () => {
    const { fetch, calls } = fakeFetch(
      () => jsonResponse(401, { success: false, code: 'unauthorized', message: 'Expired' }),
      () => jsonResponse(200, { groups: [] }),
    );
    const { client, refreshSession } = setup({ fetch });

    await expect(client.get('/api/groups')).resolves.toEqual({ groups: [] });
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(calls.map((call) => header(call, 'Authorization'))).toEqual(['Bearer token-1', 'Bearer token-2']);
  });

  it('shares one refresh between requests that fail at the same time', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { fetch, calls } = fakeFetch(
      () => jsonResponse(401, { success: false, code: 'unauthorized', message: 'Expired' }),
      () => jsonResponse(401, { success: false, code: 'unauthorized', message: 'Expired' }),
      () => jsonResponse(200, { n: 1 }),
      () => jsonResponse(200, { n: 2 }),
    );
    let token = 'token-1';
    const refreshSession = jest.fn(async () => {
      await gate;
      token = 'token-2';
      return token;
    });
    const { client } = setup({ fetch, refreshSession, getAccessToken: async () => token });

    const both = Promise.all([client.get('/api/a'), client.get('/api/b')]);
    // Let both requests receive their 401 before the refresh finishes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await expect(both).resolves.toEqual([{ n: 1 }, { n: 2 }]);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(calls.slice(2).map((call) => header(call, 'Authorization'))).toEqual(['Bearer token-2', 'Bearer token-2']);
  });

  it("doesn't refresh again when another request already got a new token", async () => {
    const { fetch, calls } = fakeFetch(
      () => jsonResponse(401, { success: false, code: 'unauthorized', message: 'Expired' }),
      () => jsonResponse(200, { ok: true }),
    );
    const { client, refreshSession, setToken } = setup({ fetch });
    // The token changes while the first request is in flight (refreshed elsewhere).
    const request = client.get('/api/groups');
    setToken('token-3');
    await expect(request).resolves.toEqual({ ok: true });
    expect(refreshSession).not.toHaveBeenCalled();
    expect(header(calls[1], 'Authorization')).toBe('Bearer token-3');
  });

  it('retries only once: a second 401 is an unauthorized error', async () => {
    const { fetch, calls } = fakeFetch(
      () => jsonResponse(401, { success: false, code: 'unauthorized', message: 'Expired' }),
      () => jsonResponse(401, { success: false, code: 'unauthorized', message: 'Expired' }),
    );
    const { client, refreshSession } = setup({ fetch });

    const error = await catchError(client.get('/api/groups'));
    expect(error.code).toBe('unauthorized');
    expect(error.status).toBe(401);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });

  it('does not retry when the refresh fails', async () => {
    const { fetch, calls } = fakeFetch(() => jsonResponse(401, { success: false, code: 'unauthorized', message: 'x' }));
    const refreshSession = jest.fn(async () => {
      throw new Error('refresh token revoked');
    });
    const { client } = setup({ fetch, refreshSession });

    const error = await catchError(client.get('/api/groups'));
    expect(error.code).toBe('unauthorized');
    expect(calls).toHaveLength(1);
  });

  it('does not refresh when there was no token to begin with', async () => {
    const { fetch } = fakeFetch(() => jsonResponse(401, { success: false, code: 'unauthorized', message: 'x' }));
    const { client, refreshSession, setToken } = setup({ fetch });
    setToken(null);
    await expect(catchError(client.get('/api/groups'))).resolves.toMatchObject({ code: 'unauthorized' });
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it('426 reports that an update is required', async () => {
    const { fetch } = fakeFetch(() =>
      jsonResponse(426, { success: false, code: 'update_required', message: 'Update the app.' }),
    );
    const { client, onUpdateRequired } = setup({ fetch });

    const error = await catchError(client.get('/api/groups'));
    expect(error.code).toBe('update_required');
    expect(error.status).toBe(426);
    expect(onUpdateRequired).toHaveBeenCalledTimes(1);
  });

  it('426 without a body is still an update', async () => {
    const { fetch } = fakeFetch(() => new Response('Upgrade Required', { status: 426 }));
    const { client, onUpdateRequired } = setup({ fetch });
    await expect(catchError(client.get('/api/x'))).resolves.toMatchObject({ code: 'update_required' });
    expect(onUpdateRequired).toHaveBeenCalledTimes(1);
  });

  it("maps errors by the API's code and keeps request-error messages", async () => {
    const { fetch } = fakeFetch(
      () => jsonResponse(400, { success: false, message: 'Split amounts must add up to the total' }),
      () => jsonResponse(503, { success: false, code: 'auth_unavailable', message: 'raw' }),
      () => jsonResponse(500, { success: false, message: 'duplicate key value violates unique constraint' }),
      () => jsonResponse(404, { success: false, message: 'Not found' }),
      () => jsonResponse(403, { success: false, code: 'reauthentication_required', message: 'Sign in again' }),
    );
    const { client } = setup({ fetch });

    const badRequest = await catchError(client.post('/api/expenses', {}));
    expect(badRequest).toMatchObject({ code: 'validation_failed', status: 400, message: 'Split amounts must add up to the total' });
    expect(badRequest.retryable).toBe(false);

    const unavailable = await catchError(client.get('/api/groups'));
    expect(unavailable.code).toBe('auth_unavailable');
    expect(unavailable.message).toBe("Couldn't check your sign-in. Try again in a moment.");
    expect(unavailable.retryable).toBe(true);

    const server = await catchError(client.get('/api/groups'));
    expect(server.code).toBe('server_error');
    expect(server.message).not.toContain('duplicate key');

    await expect(catchError(client.get('/api/groups/9'))).resolves.toMatchObject({ code: 'not_found', status: 404 });
    await expect(catchError(client.delete('/api/account'))).resolves.toMatchObject({
      code: 'reauthentication_required',
      status: 403,
    });
  });

  it('keeps API codes this app version does not know yet', async () => {
    const { fetch } = fakeFetch(
      () => jsonResponse(400, { success: false, code: 'already_settled', message: "You're already settled up." }),
      () => jsonResponse(400, { success: false, code: 'some_future_code', message: 'Something new happened.' }),
    );
    const { client } = setup({ fetch });
    await expect(catchError(client.post('/api/settlements', {}))).resolves.toMatchObject({
      code: 'already_settled',
      message: "You're already settled up.",
    });
    await expect(catchError(client.post('/api/x', {}))).resolves.toMatchObject({
      code: 'some_future_code',
      message: 'Something new happened.',
    });
  });

  it('treats a non-JSON success (e.g. an HTML page) as a bad response', async () => {
    const { fetch } = fakeFetch(() => new Response('<html>Sign in</html>', { status: 200 }));
    const { client } = setup({ fetch });
    await expect(catchError(client.get('/api/groups'))).resolves.toMatchObject({ code: 'bad_response' });
  });

  it('returns undefined for an empty success', async () => {
    const { fetch } = fakeFetch(() => new Response(null, { status: 204 }));
    const { client } = setup({ fetch });
    await expect(client.delete('/api/friendships/1')).resolves.toBeUndefined();
  });

  it('maps a failed fetch to a network error', async () => {
    const { fetch } = fakeFetch(() => {
      throw new TypeError('Network request failed');
    });
    const { client } = setup({ fetch });
    const error = await catchError(client.get('/api/groups'));
    expect(error).toMatchObject({ code: 'network', status: null });
    expect(error.retryable).toBe(true);
  });

  it('times out after the configured time', async () => {
    const { fetch } = fakeFetch(
      ({ init }) =>
        hangUntilAborted(init),
    );
    const { client } = setup({ fetch, timeoutMs: 20 });
    await expect(catchError(client.get('/api/groups'))).resolves.toMatchObject({ code: 'timeout', status: null });
  });

  it('uses a 15 second timeout by default', async () => {
    jest.useFakeTimers();
    try {
      const { fetch } = fakeFetch(
        ({ init }) =>
          hangUntilAborted(init),
      );
      const { client } = setup({ fetch });
      const result = catchError(client.get('/api/groups'));
      await jest.advanceTimersByTimeAsync(14_999);
      expect(fetch).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toMatchObject({ code: 'timeout' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('passes cancellation from the caller through', async () => {
    const { fetch } = fakeFetch(
      ({ init }) =>
        hangUntilAborted(init),
    );
    const { client } = setup({ fetch });
    const controller = new AbortController();
    const result = catchError(client.get('/api/groups', { signal: controller.signal }));
    // Abort while the request is in flight.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetch).toHaveBeenCalledTimes(1);
    controller.abort();
    await expect(result).resolves.toMatchObject({ code: 'aborted' });
  });

  it('does not send a request that was cancelled before it started', async () => {
    const { fetch } = fakeFetch();
    const { client } = setup({ fetch });
    const controller = new AbortController();
    controller.abort();
    await expect(catchError(client.get('/api/groups', { signal: controller.signal }))).resolves.toMatchObject({
      code: 'aborted',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  describe('while the body arrives', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    /** A server that has sent its headers; the test decides what happens to the body. */
    function streaming(status = 200) {
      let body!: ReadableStreamDefaultController<Uint8Array>;
      const respond = ({ init }: FetchCall) => {
        const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (body = controller) });
        // Like fetch: aborting the request also ends the body.
        init.signal?.addEventListener('abort', () => body.error(new Error('aborted')));
        // Not a real Response: the one in the test environment doesn't support streams.
        const text = async () => {
          const reader = stream.getReader();
          const decoder = new TextDecoder();
          let read = '';
          for (let part = await reader.read(); !part.done; part = await reader.read()) {
            read += decoder.decode(part.value, { stream: true });
          }
          return read;
        };
        return { status, ok: status >= 200 && status < 300, body: stream, text } as unknown as Response;
      };
      return {
        respond,
        send: (bytes: string | Uint8Array) =>
          body.enqueue(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes),
        end: () => body.close(),
        drop: () => body.error(new TypeError('The network connection was lost.')),
      };
    }

    function watch(promise: Promise<unknown>) {
      const settled = jest.fn();
      promise.then(settled, settled);
      return settled;
    }

    it('times out when the body stalls, 15 seconds after the last piece', async () => {
      const server = streaming();
      const { client } = setup({ fetch: fakeFetch(server.respond).fetch });
      const result = catchError(client.post('/api/expenses', {}));
      const settled = watch(result);
      await jest.advanceTimersByTimeAsync(4_000);
      server.send('{"success":');
      await jest.advanceTimersByTimeAsync(14_999);
      expect(settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalled();
      await expect(result).resolves.toMatchObject({ code: 'timeout', status: null, retryable: true });
      expect(jest.getTimerCount()).toBe(0);
    });

    it('times out when nothing follows the headers', async () => {
      const server = streaming();
      const { client } = setup({ fetch: fakeFetch(server.respond).fetch });
      const result = catchError(client.get('/api/groups'));
      await jest.advanceTimersByTimeAsync(15_000);
      await expect(result).resolves.toMatchObject({ code: 'timeout' });
    });

    it('lets a slow download that keeps going finish, and joins split characters', async () => {
      const server = streaming();
      const { client } = setup({ fetch: fakeFetch(server.respond).fetch });
      const result = client.get('/api/groups/1');
      const bytes = new TextEncoder().encode('{"name":"Café 🧾"}');
      for (const byte of bytes) {
        await jest.advanceTimersByTimeAsync(10_000);
        server.send(Uint8Array.of(byte));
      }
      server.end();
      await expect(result).resolves.toEqual({ name: 'Café 🧾' });
      expect(jest.getTimerCount()).toBe(0);
    });

    it('reports a dropped connection as a network error, not as an empty success', async () => {
      const server = streaming();
      const { client } = setup({ fetch: fakeFetch(server.respond).fetch });
      const result = catchError(client.post('/api/expenses', {}));
      await jest.advanceTimersByTimeAsync(0);
      server.send('{"success":');
      server.drop();
      await expect(result).resolves.toMatchObject({ code: 'network', status: null });
      expect(jest.getTimerCount()).toBe(0);
    });

    it('can still be cancelled by the caller, and removes its listener', async () => {
      const server = streaming();
      const { client } = setup({ fetch: fakeFetch(server.respond).fetch });
      const controller = new AbortController();
      const add = jest.spyOn(controller.signal, 'addEventListener');
      const remove = jest.spyOn(controller.signal, 'removeEventListener');
      const result = catchError(client.get('/api/groups', { signal: controller.signal }));
      await jest.advanceTimersByTimeAsync(1_000);
      controller.abort();
      await expect(result).resolves.toMatchObject({ code: 'aborted' });
      expect(remove.mock.calls).toEqual(add.mock.calls);
      expect(add).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it.each([
      [400, 'validation_failed'],
      [426, 'update_required'],
      [500, 'server_error'],
    ])('keeps the meaning of a %i whose body never completes', async (status, code) => {
      const server = streaming(status);
      const { client } = setup({ fetch: fakeFetch(server.respond).fetch });
      const result = catchError(client.get('/api/groups'));
      await jest.advanceTimersByTimeAsync(15_000);
      await expect(result).resolves.toMatchObject({ code, status });
    });

    it('still refreshes and retries when the body of a 401 is lost', async () => {
      const server = streaming(401);
      const { fetch, calls } = fakeFetch(server.respond, () => jsonResponse(200, { groups: [] }));
      const { client, refreshSession } = setup({ fetch });
      const result = client.get('/api/groups');
      await jest.advanceTimersByTimeAsync(0);
      server.drop();
      await expect(result).resolves.toEqual({ groups: [] });
      expect(refreshSession).toHaveBeenCalledTimes(1);
      expect(header(calls[1], 'Authorization')).toBe('Bearer token-2');
      expect(jest.getTimerCount()).toBe(0);
    });

    it('returns undefined for an empty streamed success', async () => {
      const server = streaming(204);
      const { client } = setup({ fetch: fakeFetch(server.respond).fetch });
      const result = client.delete('/api/friendships/1');
      await jest.advanceTimersByTimeAsync(0);
      server.end();
      await expect(result).resolves.toBeUndefined();
    });
  });
});
