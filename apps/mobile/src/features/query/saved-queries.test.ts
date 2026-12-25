import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query';

import { ApiError } from '@/features/api/errors';

import { SAVED_LIMITS, createSavedQueries } from './saved-queries';

const NAME = 'saved-queries';
const DAY = 24 * 60 * 60_000;

function policy([kind]: QueryKey) {
  if (kind === 'home') return { priority: 0, maxCharacters: 50_000 };
  if (kind === 'page') return { priority: 1, maxCharacters: 30_000 };
  return null;
}

/** The device's storage, which outlives the app. `hold` keeps the next operations waiting. */
function device() {
  const items = new Map<string, string>();
  const waiting: (() => void)[] = [];
  let holding = false;
  const step = () => (holding ? new Promise<void>((resolve) => waiting.push(resolve)) : Promise.resolve());
  const storage = {
    getItem: jest.fn(async (name: string) => {
      await step();
      return items.get(name) ?? null;
    }),
    setItem: jest.fn(async (name: string, value: string) => {
      await step();
      items.set(name, value);
    }),
    removeItem: jest.fn(async (name: string) => {
      items.delete(name);
    }),
  };
  return {
    items,
    storage,
    hold: () => (holding = true),
    release: () => {
      holding = false;
      waiting.splice(0).forEach((resolve) => resolve());
    },
  };
}

const clients: QueryClient[] = [];

/** One run of the app on that device. */
function launch(storage: ReturnType<typeof device>['storage'], appVersion = '1.0.0') {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
  clients.push(client);
  return { client, saved: createSavedQueries({ client, storage, appVersion, policy }) };
}

/** A device on which `person` used the app, with this data loaded. */
async function usedBy(person: string, data: [QueryKey, unknown][], appVersion?: string) {
  const phone = device();
  const app = launch(phone.storage, appVersion);
  await app.saved.start(person);
  for (const [key, value] of data) app.client.setQueryData(key, value);
  await jest.advanceTimersByTimeAsync(SAVED_LIMITS.saveDelay);
  phone.storage.setItem.mockClear();
  return { phone, ...app };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.useRealTimers();
});

describe('starting the app again', () => {
  it('shows what was saved and refreshes it, however recent it is', async () => {
    const { phone } = await usedBy('ann', [[['home'], { total: 5 }]]);
    const loadedAt = Date.now() - SAVED_LIMITS.saveDelay;
    const { client, saved } = launch(phone.storage);
    await saved.start('ann');

    expect(client.getQueryData(['home'])).toEqual({ total: 5 });
    expect(client.getQueryState(['home'])).toMatchObject({ dataUpdatedAt: loadedAt, isInvalidated: true });
    expect(saved.isRestored(['home'], loadedAt)).toBe(true);

    const queryFn = jest.fn(async () => ({ total: 6 }));
    const screen = new QueryObserver(client, { queryKey: ['home'], queryFn });
    const close = screen.subscribe(() => undefined);
    expect(screen.getCurrentResult().data).toEqual({ total: 5 });
    await jest.advanceTimersByTimeAsync(10);
    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(screen.getCurrentResult().data).toEqual({ total: 6 });
    expect(saved.isRestored(['home'], screen.getCurrentResult().dataUpdatedAt)).toBe(false);
    close();
  });

  it('stops counting as restored after a refresh that changed nothing', async () => {
    const { phone } = await usedBy('ann', [[['home'], { total: 5 }]]);
    const { client, saved } = launch(phone.storage);
    await saved.start('ann');
    await client.fetchQuery({ queryKey: ['home'], queryFn: async () => ({ total: 5 }) });
    expect(saved.isRestored(['home'], client.getQueryState(['home'])!.dataUpdatedAt)).toBe(false);
  });

  it("never shows another person's data, and removes it", async () => {
    const { phone } = await usedBy('ann', [[['home'], { total: 5 }]]);
    const { client, saved } = launch(phone.storage);
    await saved.start('bob');
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    await jest.advanceTimersByTimeAsync(0);
    expect(phone.items.size).toBe(0);
  });

  it.each([
    ['not JSON', () => '{"format":1,"appVers'],
    ['something else', () => 'null'],
    ['another format', (text: string) => text.replace('"format":1', '"format":0')],
    ['without entries', (text: string) => text.replace('"entries"', '"other"')],
  ])('discards a broken file: %s', async (_name, damage) => {
    const { phone } = await usedBy('ann', [[['home'], { total: 5 }]]);
    phone.items.set(NAME, damage(phone.items.get(NAME)!));
    const { client, saved } = launch(phone.storage);
    await saved.start('ann');
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    await jest.advanceTimersByTimeAsync(0);
    expect(phone.items.size).toBe(0);
  });

  it('discards what another app version saved', async () => {
    const { phone } = await usedBy('ann', [[['home'], { total: 5 }]], '1.0.0');
    const { client, saved } = launch(phone.storage, '1.0.1');
    await saved.start('ann');
    expect(client.getQueryData(['home'])).toBeUndefined();
  });

  it('leaves out data that is too old, or from before the clock was set back', async () => {
    const { phone } = await usedBy('ann', [[['home'], { total: 5 }]]);
    const usedAt = Date.now();
    jest.setSystemTime(usedAt + SAVED_LIMITS.maxAge);
    const later = launch(phone.storage);
    await later.saved.start('ann');
    expect(later.client.getQueryData(['home'])).toBeUndefined();
    jest.setSystemTime(usedAt - DAY);
    const earlier = launch(phone.storage);
    await earlier.saved.start('ann');
    expect(earlier.client.getQueryData(['home'])).toBeUndefined();
  });

  it('starts without the saved data when the storage is slow, and fills in only what is missing', async () => {
    const { phone } = await usedBy('ann', [
      [['home'], { total: 5 }],
      [['page', 1], { name: 'Trip' }],
    ]);
    const { client, saved } = launch(phone.storage);
    phone.hold();
    let started = false;
    void saved.start('ann').then(() => (started = true));
    await jest.advanceTimersByTimeAsync(SAVED_LIMITS.restoreTimeout - 1);
    expect(started).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(started).toBe(true);

    client.setQueryData(['home'], { total: 9 });
    phone.release();
    await jest.advanceTimersByTimeAsync(0);
    expect(client.getQueryData(['home'])).toEqual({ total: 9 });
    expect(client.getQueryData(['page', 1])).toEqual({ name: 'Trip' });
  });

  it('starts when the storage fails', async () => {
    const phone = device();
    phone.storage.getItem.mockRejectedValue(new Error('disk'));
    phone.storage.setItem.mockRejectedValue(new Error('disk'));
    const { client, saved } = launch(phone.storage);
    await saved.start('ann');
    client.setQueryData(['home'], { total: 5 });
    await saved.flush();
    expect(client.getQueryData(['home'])).toEqual({ total: 5 });
  });
});

describe('what is saved', () => {
  it('leaves out everything that is not on the list, and answers that are too large', async () => {
    const { phone } = await usedBy('ann', [
      [['home'], { total: 5 }],
      [['search', 'bo'], { users: [] }],
      [['page', 1], { history: 'x'.repeat(30_000) }],
    ]);
    const { entries } = JSON.parse(phone.items.get(NAME)!);
    expect(entries.map((entry: { key: QueryKey }) => entry.key)).toEqual([['home']]);
  });

  it('stays under the limit: first the tabs, then the pages opened last', async () => {
    const { phone, client, saved } = await usedBy('ann', []);
    for (let id = 1; id <= 5; id++) {
      client.setQueryData(['page', id], { history: 'x'.repeat(25_000) });
      await jest.advanceTimersByTimeAsync(10);
    }
    client.setQueryData(['home'], { total: 5 });
    await saved.flush();
    const text = phone.items.get(NAME)!;
    expect(text.length).toBeLessThan(SAVED_LIMITS.maxCharacters + 200);
    const { entries } = JSON.parse(text);
    expect(entries.map((entry: { key: QueryKey }) => entry.key)).toEqual([['home'], ['page', 5], ['page', 4], ['page', 3]]);
  });

  it('writes many changes once, and not again for a while', async () => {
    const { phone, client } = await usedBy('ann', [[['home'], { total: 0 }]]);
    for (let total = 1; total <= 100; total++) {
      client.setQueryData(['home'], { total });
      await jest.advanceTimersByTimeAsync(100);
    }
    expect(phone.storage.setItem).toHaveBeenCalledTimes(0);
    await jest.advanceTimersByTimeAsync(SAVED_LIMITS.saveInterval);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(1);
    expect(phone.items.get(NAME)).toContain('"total":100');
  });

  it('waits for answers that are still on their way, but not for one that hangs', async () => {
    const { phone, client } = await usedBy('ann', []);
    const load = (id: number, ms: number) =>
      void client
        .fetchQuery({
          queryKey: ['page', id],
          queryFn: () => new Promise((resolve) => setTimeout(() => resolve({ id }), ms)),
        })
        // Cancelled when the test ends.
        .catch(() => undefined);
    client.setQueryData(['home'], { total: 5 });
    load(1, 3_500);
    await jest.advanceTimersByTimeAsync(3_400);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(0);
    await jest.advanceTimersByTimeAsync(SAVED_LIMITS.saveDelay);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(1);
    expect(phone.items.get(NAME)).toContain('["page",1]');

    load(2, 60 * 60_000);
    client.setQueryData(['home'], { total: 6 });
    await jest.advanceTimersByTimeAsync(2 * SAVED_LIMITS.saveInterval + SAVED_LIMITS.saveDelay);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(2);
    expect(phone.items.get(NAME)).toContain('"total":6');
  });

  it('writes nothing for refreshes without news, except to renew the age', async () => {
    const { phone, client } = await usedBy('ann', [[['home'], { total: 5 }]]);
    const refresh = () => client.fetchQuery({ queryKey: ['home'], queryFn: async () => ({ total: 5 }), staleTime: 0 });
    for (let minute = 1; minute < 59; minute++) {
      await refresh();
      await jest.advanceTimersByTimeAsync(60_000);
    }
    expect(phone.storage.setItem).toHaveBeenCalledTimes(0);
    await jest.advanceTimersByTimeAsync(2 * 60_000);
    await refresh();
    await jest.advanceTimersByTimeAsync(SAVED_LIMITS.saveInterval);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(1);
  });

  it('saves right away when the app is left, if something changed', async () => {
    const { phone, client, saved } = await usedBy('ann', [[['home'], { total: 5 }]]);
    await saved.flush();
    expect(phone.storage.setItem).toHaveBeenCalledTimes(0);
    client.setQueryData(['home'], { total: 6 });
    await saved.flush();
    expect(phone.items.get(NAME)).toContain('"total":6');
  });

  it('keeps data whose refresh failed, but not what the person may no longer see', async () => {
    const { phone, client, saved } = await usedBy('ann', [
      [['home'], { total: 5 }],
      [['page', 1], { name: 'Trip' }],
    ]);
    const fail = (queryKey: QueryKey, error: Error) =>
      client.fetchQuery({ queryKey, queryFn: () => Promise.reject(error), staleTime: 0 }).catch(() => undefined);
    await fail(['home'], new ApiError('network', null, 'Offline'));
    await fail(['page', 1], new ApiError('not_a_member', 403, 'Not a member'));
    await saved.flush();
    const { entries } = JSON.parse(phone.items.get(NAME)!);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ key: ['home'], data: { total: 5 } });
    expect(phone.items.get(NAME)).not.toContain('Offline');
  });
});

describe('signing out and switching', () => {
  it('removes the data, also when a write is under way', async () => {
    const { phone, client, saved } = await usedBy('ann', [[['home'], { total: 5 }]]);
    client.setQueryData(['home'], { total: 6 });
    phone.hold();
    void saved.flush();
    await jest.advanceTimersByTimeAsync(0);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(1);

    let ended = false;
    void saved.end().then(() => (ended = true));
    await jest.advanceTimersByTimeAsync(0);
    expect(ended).toBe(false);
    phone.release();
    await jest.advanceTimersByTimeAsync(0);
    expect(ended).toBe(true);
    expect(phone.items.size).toBe(0);
  });

  it("doesn't begin a write that was still waiting", async () => {
    const { phone, client, saved } = await usedBy('ann', [[['home'], { total: 5 }]]);
    phone.hold();
    for (const total of [6, 7]) {
      client.setQueryData(['home'], { total });
      void saved.flush();
      await jest.advanceTimersByTimeAsync(0);
    }
    void saved.end();
    phone.release();
    await jest.advanceTimersByTimeAsync(0);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(1);
    expect(phone.items.size).toBe(0);
  });

  it('writes nothing after signing out', async () => {
    const { phone, client, saved } = await usedBy('ann', [[['home'], { total: 5 }]]);
    client.setQueryData(['home'], { total: 6 });
    await saved.end();
    client.setQueryData(['home'], { total: 7 });
    await saved.flush();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(phone.storage.setItem).toHaveBeenCalledTimes(0);
    expect(phone.items.size).toBe(0);
  });

  it('shows nothing when signing out while the data is being read', async () => {
    const { phone } = await usedBy('ann', [[['home'], { total: 5 }]]);
    const { client, saved } = launch(phone.storage);
    phone.hold();
    void saved.start('ann');
    void saved.end();
    void saved.start('bob');
    phone.release();
    await jest.advanceTimersByTimeAsync(SAVED_LIMITS.restoreTimeout);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    expect(phone.items.size).toBe(0);
  });

  it('keeps a quick sign-out and sign-in apart, with a write of the first person under way', async () => {
    const { phone, client, saved } = await usedBy('ann', [[['home'], { owner: 'ann' }]]);
    client.setQueryData(['home'], { owner: 'ann', total: 6 });
    phone.hold();
    void saved.flush();
    await jest.advanceTimersByTimeAsync(0);
    void saved.end();
    client.clear();
    void saved.start('bob');
    client.setQueryData(['home'], { owner: 'bob' });
    phone.release();
    await jest.advanceTimersByTimeAsync(SAVED_LIMITS.saveInterval);
    expect(client.getQueryData(['home'])).toEqual({ owner: 'bob' });
    expect(phone.items.get(NAME)).toContain('"person":"bob"');
    expect(phone.items.get(NAME)).not.toContain('ann');
  });

  it('empties open screens when someone else is signed in without signing out first', async () => {
    const { phone, client, saved } = await usedBy('ann', [[['home'], { owner: 'ann' }]]);
    let answer: (value: unknown) => void = () => undefined;
    const screen = new QueryObserver(client, {
      queryKey: ['home'],
      queryFn: () => new Promise((resolve) => (answer = resolve)),
    });
    const close = screen.subscribe(() => undefined);
    void saved.start('bob');
    expect(screen.getCurrentResult().data).toBeUndefined();
    await jest.advanceTimersByTimeAsync(0);
    answer({ owner: 'bob' });
    await jest.advanceTimersByTimeAsync(SAVED_LIMITS.saveInterval);
    expect(screen.getCurrentResult().data).toEqual({ owner: 'bob' });
    expect(phone.items.get(NAME)).not.toContain('ann');
    close();
  });

  it("doesn't hold up signing out when the storage hangs", async () => {
    const phone = device();
    const { saved } = launch(phone.storage);
    phone.hold();
    void saved.start('ann');
    let ended = false;
    void saved.end().then(() => (ended = true));
    await jest.advanceTimersByTimeAsync(2_000);
    expect(ended).toBe(true);
  });
});
