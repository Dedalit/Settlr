import { endLocalSession } from './end-session';

type Auth = Parameters<typeof endLocalSession>[0];

/** Supabase's sign-out: the event once the session is removed, the promise once the server answered. */
function fakeAuth() {
  const listeners = new Set<(event: string) => void>();
  let answer: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const signOut = jest.fn(
    () =>
      new Promise((resolve, reject) => {
        answer = () => resolve({ error: null });
        fail = reject;
      }),
  );
  const auth = {
    signOut,
    onAuthStateChange: (listener: (event: string) => void) => {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    },
  };
  return {
    auth: auth as unknown as Auth,
    signOut,
    listeners,
    emit: (event: string) => [...listeners].forEach((listener) => listener(event)),
    answer: () => answer(),
    fail: () => fail(new Error('failed')),
  };
}

async function isDone(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  for (let i = 0; i < 10; i++) await Promise.resolve();
  return done;
}

it("doesn't wait for a server that never answers", async () => {
  const { auth, signOut, emit, listeners } = fakeAuth();
  const ended = endLocalSession(auth);
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(await isDone(ended)).toBe(false);
  emit('INITIAL_SESSION');
  expect(await isDone(ended)).toBe(false);
  emit('SIGNED_OUT');
  expect(await isDone(ended)).toBe(true);
  expect(listeners.size).toBe(0);
});

it('also ends when Supabase finishes or fails without the event', async () => {
  const finished = fakeAuth();
  const first = endLocalSession(finished.auth);
  finished.answer();
  expect(await isDone(first)).toBe(true);

  const failed = fakeAuth();
  const second = endLocalSession(failed.auth);
  failed.fail();
  expect(await isDone(second)).toBe(true);
  expect(failed.listeners.size).toBe(0);
});
