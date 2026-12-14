import { type WidgetEntry, NO_DATA, SIGNED_OUT } from './model';
import { createWidgetSync } from './sync';

const ALICE = 'alice-id';
const BOB = 'bob-id';

/** A fake widget: what it shows, and an API whose answers the test sends by hand. */
function setUp({ available = true } = {}) {
  const requests: { signal: AbortSignal; answer: (text: string) => Promise<void>; fail: () => Promise<void> }[] = [];
  let shown: WidgetEntry[] = [];
  let time = 1_000_000;
  const write = jest.fn((entries: WidgetEntry[]) => {
    shown = entries;
  });
  const load = jest.fn(
    (signal: AbortSignal) =>
      new Promise<WidgetEntry[]>((resolve, reject) => {
        requests.push({
          signal,
          answer: async (text) => {
            resolve(entriesFor(text));
            await settle();
          },
          fail: async () => {
            reject(new Error('offline'));
            await settle();
          },
        });
      }),
  );
  return {
    sync: createWidgetSync({ available: () => available, write, load, now: () => time }),
    write,
    load,
    requests,
    shown: () => shown.map((entry) => (entry.props.kind === 'balances' ? entry.props.title : entry.props.message)),
    later: (ms: number) => {
      time += ms;
    },
  };
}

// Two entries, like real balances: the second is planned for tomorrow.
function entriesFor(text: string): WidgetEntry[] {
  const props = { kind: 'balances' as const, title: text, people: [], updatedAt: 0, outdated: false, spoken: text };
  return [
    { date: new Date(0), props },
    { date: new Date(1), props: { ...props, outdated: true } },
  ];
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

const signedOut = [SIGNED_OUT.kind === 'message' && SIGNED_OUT.message];
const noData = [NO_DATA.kind === 'message' && NO_DATA.message];

describe('signing in and out', () => {
  it('shows the balances after signing in, and a neutral message until then', async () => {
    const { sync, shown, requests } = setUp();
    sync.setPerson(null);
    sync.setPerson(ALICE);
    expect(shown()).toEqual(noData);
    await requests[0]!.answer('Alice');
    expect(shown()).toEqual(['Alice', 'Alice']);
  });

  it('clears everything at once on sign-out, planned entries too', async () => {
    const { sync, shown, requests } = setUp();
    sync.setPerson(ALICE);
    await requests[0]!.answer('Alice');
    sync.setPerson(null);
    expect(shown()).toEqual(signedOut);
  });

  it('ignores an answer that arrives after sign-out', async () => {
    const { sync, shown, requests } = setUp();
    sync.setPerson(ALICE);
    sync.setPerson(null);
    expect(requests[0]!.signal.aborted).toBe(true);
    await requests[0]!.answer('Alice');
    expect(shown()).toEqual(signedOut);
  });

  it('ignores the previous person’s answer after someone else signs in', async () => {
    const { sync, shown, requests } = setUp();
    sync.setPerson(ALICE);
    sync.setPerson(null);
    sync.setPerson(BOB);
    await requests[0]!.answer('Alice');
    expect(shown()).toEqual(noData);
    await requests[1]!.answer('Bob');
    expect(shown()).toEqual(['Bob', 'Bob']);
  });

  it('clears the widget when the person changes without a sign-out', async () => {
    const { sync, shown, requests } = setUp();
    sync.setPerson(ALICE);
    await requests[0]!.answer('Alice');
    sync.setPerson(BOB);
    expect(shown()).toEqual(noData);
  });

  it('clears the widget when the app starts signed out', () => {
    const { sync, shown } = setUp();
    sync.setPerson(null);
    expect(shown()).toEqual(signedOut);
  });

  it('keeps what it shows when the app starts signed in, until the new numbers are there', async () => {
    const { sync, write, shown, requests } = setUp();
    sync.setPerson(ALICE);
    expect(write).not.toHaveBeenCalled();
    await requests[0]!.answer('Alice');
    expect(shown()).toEqual(['Alice', 'Alice']);
  });

  it('never loads or shows anything while signed out', async () => {
    const { sync, load, write } = setUp();
    await sync.refresh();
    sync.setPerson(null);
    await sync.refresh();
    await sync.refreshIfOld();
    expect(load).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('does nothing when told about the same person again', async () => {
    const { sync, load } = setUp();
    sync.setPerson(ALICE);
    sync.setPerson(ALICE);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('refreshing', () => {
  it('shows the newest answer, even if an older one comes later', async () => {
    const { sync, shown, requests } = setUp();
    sync.setPerson(ALICE);
    void sync.refresh();
    expect(requests[0]!.signal.aborted).toBe(true);
    await requests[1]!.answer('new');
    await requests[0]!.answer('old');
    expect(shown()).toEqual(['new', 'new']);
  });

  it('skips numbers that are fresh or on their way when the app opens', async () => {
    const { sync, load, later, requests } = setUp();
    sync.setPerson(ALICE);
    void sync.refreshIfOld();
    expect(load).toHaveBeenCalledTimes(1);
    await requests[0]!.answer('Alice');
    later(10_000);
    void sync.refreshIfOld();
    expect(load).toHaveBeenCalledTimes(1);
    later(60_000);
    void sync.refreshIfOld();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('starts again when the app opens and the last request was frozen with it', async () => {
    const { sync, shown, later, requests } = setUp();
    sync.setPerson(ALICE);
    later(60 * 60_000);
    void sync.refreshIfOld();
    expect(requests[0]!.signal.aborted).toBe(true);
    await requests[1]!.answer('now');
    await requests[0]!.answer('an hour ago');
    expect(shown()).toEqual(['now', 'now']);
  });

  it("doesn't count a cancelled request's failure against the one that replaced it", async () => {
    const { sync, load, requests } = setUp();
    sync.setPerson(ALICE);
    void sync.refresh();
    await requests[0]!.fail();
    void sync.refreshIfOld();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads nothing where there is no widget', () => {
    const { sync, load } = setUp({ available: false });
    sync.setPerson(ALICE);
    void sync.refresh();
    void sync.refreshIfOld();
    expect(load).not.toHaveBeenCalled();
  });

  it('always refreshes after a change', async () => {
    const { sync, load, requests } = setUp();
    sync.setPerson(ALICE);
    await requests[0]!.answer('Alice');
    void sync.refresh();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps the old numbers when loading fails, and tries again', async () => {
    const { sync, shown, requests, load, later } = setUp();
    sync.setPerson(ALICE);
    await requests[0]!.answer('Alice');
    later(60_000);
    void sync.refresh();
    await requests[1]!.fail();
    expect(shown()).toEqual(['Alice', 'Alice']);
    void sync.refreshIfOld();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('never throws when the widget can’t be updated', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { sync, write, requests } = setUp();
    write.mockImplementation(() => {
      throw new Error('no widget');
    });
    sync.setPerson(ALICE);
    await requests[0]!.answer('Alice');
    expect(() => sync.setPerson(null)).not.toThrow();
    warn.mockRestore();
  });
});
