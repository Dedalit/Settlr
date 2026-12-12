import type { PermissionState } from './ask-policy';
import {
  RESEND_AFTER_MS,
  SIGN_OUT_TIMEOUT_MS,
  STOP_TIMEOUT_MS,
  type StoredToken,
  createDeviceRegistration,
  parseStoredToken,
} from './device-registration';

const TOKEN = 'ExponentPushToken[one]';

/** A promise that is settled by the test. */
function later<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A device with a fake API; `log` is what the API was asked, in order. */
function device({ permission = 'on' as PermissionState, stored = null as StoredToken | null } = {}) {
  const log: string[] = [];
  const state = { permission, stored, now: 1_000_000, token: TOKEN as string | null };
  const deps = {
    permission: jest.fn(async () => state.permission),
    getToken: jest.fn(async (): Promise<string | null> => state.token),
    send: jest.fn(async (token: string, _signal: AbortSignal) => {
      log.push(`send ${token}`);
    }),
    remove: jest.fn(async (token: string, _signal: AbortSignal) => {
      log.push(`remove ${token}`);
    }),
    stopPushes: jest.fn(async () => {
      log.push('stop pushes');
    }),
    load: jest.fn(async () => state.stored),
    save: jest.fn(async (next: StoredToken | null) => {
      state.stored = next;
    }),
    now: () => state.now,
  };
  return { log, state, deps, registration: createDeviceRegistration(deps) };
}

describe('registering', () => {
  it('sends the token of whoever is signed in', async () => {
    const { registration, log, state } = device();
    await registration.signedIn('ana');
    expect(log).toEqual([`send ${TOKEN}`]);
    expect(state.stored).toEqual({ token: TOKEN, userId: 'ana', sentAt: state.now });
  });

  it('does nothing without permission, and does it once allowed', async () => {
    const { registration, log, state } = device({ permission: 'askable' });
    await registration.signedIn('ana');
    expect(log).toEqual([]);
    state.permission = 'on';
    await registration.check();
    expect(log).toEqual([`send ${TOKEN}`]);
  });

  it('does nothing while signed out', async () => {
    const { registration, log } = device();
    await registration.check();
    await registration.tokenChanged({ data: 'x' });
    expect(log).toEqual([]);
  });

  it("doesn't send the same token for the same person again within 24 hours", async () => {
    const stored = { token: TOKEN, userId: 'ana', sentAt: 1_000_000 };
    const recent = device({ stored });
    recent.state.now = 1_000_000 + RESEND_AFTER_MS - 1;
    await recent.registration.signedIn('ana');
    expect(recent.log).toEqual([]);

    const old = device({ stored });
    old.state.now = 1_000_000 + RESEND_AFTER_MS;
    await old.registration.signedIn('ana');
    expect(old.log).toEqual([`send ${TOKEN}`]);
  });

  it('sends it for another person, another token, or if it was never confirmed', async () => {
    for (const stored of [
      { token: TOKEN, userId: 'ben', sentAt: 1_000_000 },
      { token: 'ExponentPushToken[old]', userId: 'ana', sentAt: 1_000_000 },
      { token: TOKEN, userId: 'ana', sentAt: null },
    ]) {
      const { registration, log } = device({ stored });
      await registration.signedIn('ana');
      expect(log).toEqual([`send ${TOKEN}`]);
    }
  });

  it('tries once per start when there is no token', async () => {
    const { registration, deps, state } = device();
    state.token = null;
    await registration.signedIn('ana');
    await registration.check();
    await registration.check();
    expect(deps.getToken).toHaveBeenCalledTimes(1);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('sends a new token from the system', async () => {
    const { registration, log, state } = device();
    await registration.signedIn('ana');
    state.token = 'ExponentPushToken[two]';
    await registration.tokenChanged({ data: 'x' });
    expect(log).toEqual([`send ${TOKEN}`, 'send ExponentPushToken[two]']);
  });

  it('stays quiet when sending fails, and leaves the token unconfirmed', async () => {
    const { registration, deps, state } = device();
    deps.send.mockRejectedValueOnce(new Error('offline'));
    await expect(registration.signedIn('ana')).resolves.toBeUndefined();
    expect(state.stored).toEqual({ token: TOKEN, userId: 'ana', sentAt: null });
  });
});

describe('signing out', () => {
  it('removes the token', async () => {
    const { registration, log, state } = device();
    await registration.signedIn('ana');
    await registration.signOut();
    expect(log).toEqual([`send ${TOKEN}`, `remove ${TOKEN}`]);
    expect(state.stored).toBeNull();
  });

  it('removes a token sent in an earlier run of the app', async () => {
    const { registration, log } = device({ stored: { token: TOKEN, userId: 'ana', sentAt: 999_999 } });
    await registration.signedIn('ana');
    await registration.signOut();
    expect(log).toEqual([`remove ${TOKEN}`]);
  });

  it('calls nothing when this device was never registered', async () => {
    const { registration, log } = device({ permission: 'askable' });
    await registration.signedIn('ana');
    await registration.signOut();
    expect(log).toEqual([]);
  });

  it('works offline: the device itself stops getting pushes', async () => {
    const { registration, deps, log, state } = device();
    await registration.signedIn('ana');
    deps.remove.mockRejectedValueOnce(new Error('offline'));
    await expect(registration.signOut()).resolves.toBeUndefined();
    expect(log).toEqual([`send ${TOKEN}`, 'stop pushes']);
    expect(state.stored).toBeNull();
  });

  it('never waits longer than the timeout', async () => {
    jest.useFakeTimers();
    try {
      const { registration, deps, log } = device();
      await registration.signedIn('ana');
      let aborted = false;
      deps.remove.mockImplementationOnce((_token, signal) => {
        signal.addEventListener('abort', () => (aborted = true));
        return new Promise(() => undefined);
      });
      let finished = false;
      const signOut = registration.signOut(3000).then(() => (finished = true));
      await jest.advanceTimersByTimeAsync(2999);
      expect(finished).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await signOut;
      expect(aborted).toBe(true);
      expect(log).toContain('stop pushes');
    } finally {
      jest.useRealTimers();
    }
  });

  it('finishes when both the API and the device hang', async () => {
    jest.useFakeTimers();
    try {
      const { registration, deps, state } = device();
      await registration.signedIn('ana');
      deps.remove.mockImplementationOnce(() => new Promise(() => undefined));
      deps.stopPushes.mockImplementationOnce(() => new Promise(() => undefined));
      let finished = false;
      void registration.signOut().then(() => (finished = true));
      await jest.advanceTimersByTimeAsync(SIGN_OUT_TIMEOUT_MS + STOP_TIMEOUT_MS);
      expect(finished).toBe(true);
      expect(state.stored).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('finishes when a registration that is on its way hangs', async () => {
    jest.useFakeTimers();
    try {
      const { registration, deps, log } = device();
      let aborted = false;
      deps.send.mockImplementationOnce((_token, signal) => {
        signal.addEventListener('abort', () => (aborted = true));
        return new Promise(() => undefined);
      });
      void registration.signedIn('ana');
      await jest.advanceTimersByTimeAsync(0);
      let finished = false;
      void registration.signOut().then(() => (finished = true));
      await jest.advanceTimersByTimeAsync(SIGN_OUT_TIMEOUT_MS);
      expect(finished).toBe(true);
      expect(aborted).toBe(true);
      // It may have reached the API, so the device itself stops too.
      expect(log).toEqual(['stop pushes']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('never fails, even when the storage does', async () => {
    const { registration, deps } = device();
    await registration.signedIn('ana');
    deps.load.mockRejectedValue(new Error('storage'));
    deps.save.mockRejectedValue(new Error('storage'));
    await expect(registration.signOut()).resolves.toBeUndefined();
  });
});

describe('signing out while still registering', () => {
  it("doesn't send a token that arrives after signing out", async () => {
    const { registration, deps, log, state } = device();
    const token = later<string | null>();
    deps.getToken.mockReturnValueOnce(token.promise);
    void registration.signedIn('ana');
    await settle();
    await registration.signOut();
    token.resolve(TOKEN);
    await settle();
    expect(log).toEqual([]);
    expect(state.stored).toBeNull();
  });

  it('removes the token after a request that was already on its way', async () => {
    const { registration, deps, log, state } = device();
    const sent = later();
    deps.send.mockImplementationOnce(async (token) => {
      await sent.promise;
      log.push(`send ${token}`);
    });
    void registration.signedIn('ana');
    await settle();
    const signOut = registration.signOut();
    await settle();
    expect(log).toEqual([]);
    sent.resolve();
    await signOut;
    await settle();
    expect(log).toEqual([`send ${TOKEN}`, `remove ${TOKEN}`]);
    // Not stored again by the request that finished late.
    expect(state.stored).toBeNull();
  });

  it("doesn't let the first person's slow request register the next person", async () => {
    const { registration, deps, log, state } = device();
    const token = later<string | null>();
    deps.getToken.mockReturnValueOnce(token.promise);
    void registration.signedIn('ana');
    await settle();
    await registration.signOut();
    state.token = 'ExponentPushToken[ben]';
    await registration.signedIn('ben');
    token.resolve(TOKEN);
    await settle();
    expect(log).toEqual(['send ExponentPushToken[ben]']);
    expect(state.stored?.userId).toBe('ben');
  });
});

describe('when the session ends by itself', () => {
  it('stops pushes on the device, without calling the API', async () => {
    const { registration, log, state } = device();
    await registration.signedIn('ana');
    await registration.sessionEnded();
    expect(log).toEqual([`send ${TOKEN}`, 'stop pushes']);
    expect(state.stored).toBeNull();
  });

  it('has nothing left to do after a normal sign-out', async () => {
    const { registration, log } = device();
    await registration.signedIn('ana');
    await registration.signOut();
    await registration.sessionEnded();
    expect(log).toEqual([`send ${TOKEN}`, `remove ${TOKEN}`]);
  });

  it('also works for a session that had expired when the app started', async () => {
    const { registration, log } = device({ stored: { token: TOKEN, userId: 'ana', sentAt: 1 } });
    await registration.sessionEnded();
    expect(log).toEqual(['stop pushes']);
  });
});

describe('parseStoredToken', () => {
  it('reads what was stored', () => {
    const stored = { token: TOKEN, userId: 'ana', sentAt: 5 };
    expect(parseStoredToken(JSON.stringify(stored))).toEqual(stored);
  });

  it.each([null, '', 'nonsense', '{}', '{"token":5,"userId":"a"}'])('treats %p as none', (text) => {
    expect(parseStoredToken(text)).toBeNull();
  });
});
