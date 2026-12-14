import type { PermissionState } from './ask-policy';

// Which device gets a person's notifications: sends this device's push token to the API while
// someone is signed in and allows notifications, and takes it back when they sign out. No device
// access in here (see device.ts), so the order of things can be tested.

/** The token this device last sent, and for whom. */
export interface StoredToken {
  token: string;
  userId: string;
  /** When the API confirmed it (ms); null while that isn't known. */
  sentAt: number | null;
}

export interface RegistrationDeps {
  permission(): Promise<PermissionState>;
  /** The Expo push token, or null when there's none to be had (simulators, no project id, offline). */
  getToken(deviceToken: unknown): Promise<string | null>;
  send(token: string, signal: AbortSignal): Promise<void>;
  remove(token: string, signal: AbortSignal): Promise<void>;
  /** Stops pushes on the device itself, for when the API couldn't be told. */
  stopPushes(): Promise<void>;
  load(): Promise<StoredToken | null>;
  save(stored: StoredToken | null): Promise<void>;
  now(): number;
}

/** The same token isn't sent again for the same person within this time. */
export const RESEND_AFTER_MS = 24 * 60 * 60 * 1000;
/** Signing out waits at most this long for the API, and then this long for the device. */
export const SIGN_OUT_TIMEOUT_MS = 3000;
export const STOP_TIMEOUT_MS = 1000;

export function createDeviceRegistration(deps: RegistrationDeps) {
  let userId: string | null = null;
  // Changes whenever someone signs in or out. Anything started before the change stops.
  let turn = 0;
  // One attempt per start and person: a token that can't be had now is tried at the next start.
  let attempted = false;
  let sending: { token: string; abort: AbortController; done: Promise<void> } | null = null;
  let queue: Promise<void> = Promise.resolve();

  async function register(person: string, deviceToken: unknown): Promise<void> {
    const mine = turn;
    const stopped = () => turn !== mine;

    if ((await deps.permission()) !== 'on' || stopped()) return;
    if (attempted && deviceToken === undefined) return;
    attempted = true;

    const token = await deps.getToken(deviceToken);
    if (!token || stopped()) return;
    const stored = await deps.load();
    if (stopped() || isRecent(stored, token, person, deps.now())) return;

    // Written down before sending: if the app is closed meanwhile, signing out still knows it.
    await deps.save({ token, userId: person, sentAt: null });
    if (stopped()) return;

    const abort = new AbortController();
    const done = deps.send(token, abort.signal);
    sending = { token, abort, done };
    try {
      await done;
    } finally {
      if (sending?.done === done) sending = null;
    }
    if (stopped()) return;
    await deps.save({ token, userId: person, sentAt: deps.now() });
  }

  function start(deviceToken?: unknown): Promise<void> {
    const person = userId;
    if (!person) return Promise.resolve();
    const mine = turn;
    queue = queue.then(() => (turn === mine ? register(person, deviceToken) : undefined)).catch(() => undefined);
    return queue;
  }

  /** Nobody is signed in from here on. Returns the request that may still be on its way. */
  function stop() {
    userId = null;
    turn++;
    attempted = false;
    // Whatever is still queued would stop at once; don't let it hold up the next person.
    queue = Promise.resolve();
    return sending;
  }

  return {
    /** Someone is signed in. */
    signedIn(person: string): Promise<void> {
      if (userId !== person) {
        if (userId !== null) stop();
        userId = person;
        turn++;
        attempted = false;
      }
      return start();
    },

    /** Notifications may have been allowed since the last try. */
    check(): Promise<void> {
      return start();
    },

    /** The system gave this device another token. */
    tokenChanged(deviceToken: unknown): Promise<void> {
      return start(deviceToken);
    },

    /**
     * Before signing out, while the API can still be called: takes the token back. Never fails
     * and never takes longer than the two timeouts together.
     */
    async signOut(timeoutMs = SIGN_OUT_TIMEOUT_MS): Promise<void> {
      const onItsWay = stop();
      const abort = new AbortController();
      let token: string | null = onItsWay?.token ?? null;
      let removed = false;

      const work = (async () => {
        // A request that is already out could arrive after ours and undo it: wait for it.
        if (onItsWay) await onItsWay.done.catch(() => undefined);
        token ??= (await deps.load())?.token ?? null;
        if (!token || abort.signal.aborted) return;
        await deps.remove(token, abort.signal);
        removed = true;
      })().catch(() => undefined);

      await atMost(timeoutMs, work);
      abort.abort();
      onItsWay?.abort.abort();

      // On Android this needs the network too, so it can also hang.
      if (token && !removed) await atMost(STOP_TIMEOUT_MS, deps.stopPushes());
      await deps.save(null).catch(() => undefined);
    },

    /** The session ended by itself (expired, or revoked): the API can't be called anymore. */
    async sessionEnded(): Promise<void> {
      stop()?.abort.abort();
      const mine = turn;
      try {
        // After a normal sign-out there's nothing left to do.
        if (!(await deps.load()) || turn !== mine) return;
        await deps.stopPushes();
        if (turn === mine) await deps.save(null);
      } catch {
        // Nothing more to do here: the next sign-in moves the token.
      }
    },
  };
}

/** Waits for `work`, but no longer than `ms`, and ignores how it ends. */
async function atMost(ms: number, work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  await Promise.race([work.catch(() => undefined), timeout]);
  clearTimeout(timer);
}

function isRecent(stored: StoredToken | null, token: string, userId: string, now: number): boolean {
  if (!stored || stored.token !== token || stored.userId !== userId || stored.sentAt === null) return false;
  const age = now - stored.sentAt;
  return age >= 0 && age < RESEND_AFTER_MS;
}

/** Reads a stored token; anything unreadable counts as none. */
export function parseStoredToken(text: string | null): StoredToken | null {
  try {
    const value: unknown = text ? JSON.parse(text) : null;
    if (typeof value !== 'object' || value === null) return null;
    const { token, userId, sentAt } = value as Partial<StoredToken>;
    if (typeof token !== 'string' || typeof userId !== 'string') return null;
    return { token, userId, sentAt: typeof sentAt === 'number' ? sentAt : null };
  } catch {
    return null;
  }
}
