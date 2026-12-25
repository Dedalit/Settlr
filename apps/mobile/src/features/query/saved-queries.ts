import { type QueryClient, type QueryKey, hashKey, notifyManager } from '@tanstack/react-query';

import { isApiError } from '@/features/api/errors';

// Saves loaded data on the device, so the next start of the app shows it at once (also offline) and
// refreshes it. It belongs to one person: nothing is read, shown or written for anybody else.

/** Raise this when what is saved changes shape. Another app version discards it too. */
const FORMAT = 1;
const NAME = 'saved-queries';
const MINUTE = 60_000;

export const SAVED_LIMITS = {
  /** Older data isn't shown. */
  maxAge: 7 * 24 * 60 * MINUTE,
  /** Everything together: it is decrypted and parsed while the splash screen is up. */
  maxCharacters: 100_000,
  /** The app starts without the saved data when reading it takes longer; it's filled in later. */
  restoreTimeout: 500,
  /** Changes are saved together, this long after the first one... */
  saveDelay: 2_000,
  /** ...and at most this often. Leaving the app saves right away. */
  saveInterval: 15_000,
  /** Data that is refreshed but stays the same is only saved again to renew its age. */
  renewAfter: 60 * MINUTE,
};

/** How long signing out waits for the storage. */
const END_TIMEOUT = 2_000;

export interface SavePolicy {
  /** The lowest are saved first, until `maxCharacters` is reached. */
  priority: number;
  /** A larger answer isn't saved. */
  maxCharacters: number;
}

export interface SavedQueriesOptions {
  client: QueryClient;
  storage: {
    getItem(name: string): Promise<string | null>;
    setItem(name: string, value: string): Promise<void>;
    removeItem(name: string): Promise<void>;
  };
  appVersion: string;
  /** Null: never saved. */
  policy: (queryKey: QueryKey) => SavePolicy | null;
}

interface Entry {
  key: QueryKey;
  updatedAt: number;
  data: unknown;
}

interface SavedFile {
  format: number;
  appVersion: string;
  person: string;
  entries: Entry[];
}

export function createSavedQueries({ client, storage, appVersion, policy }: SavedQueriesOptions) {
  let person: string | null = null;
  /** Changes with the person, so work still under way for the previous one stops. */
  let generation = 0;
  let starting: Promise<void> = Promise.resolve();
  let restored = false;
  let unsubscribe: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let savedAt = -Infinity;
  /** What the storage holds, by query hash. Also has what was too large. */
  let saved = new Map<string, Entry>();
  /** Restored data that hasn't been refreshed yet: when it was loaded, by query hash. */
  let restoredAt = new Map<string, number>();

  // One storage operation at a time, so removing always comes after a write that was under way.
  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task);
    queue = run.catch(() => undefined);
    return run;
  }
  const remove = () => enqueue(() => storage.removeItem(NAME)).catch(() => undefined);

  function leave(): void {
    generation++;
    person = null;
    restored = false;
    unsubscribe?.();
    unsubscribe = null;
    if (timer) clearTimeout(timer);
    timer = null;
    savedAt = -Infinity;
    saved = new Map();
    restoredAt = new Map();
  }

  async function restore(owner: string, current: number): Promise<void> {
    const text = await enqueue(() => storage.getItem(NAME)).catch(() => null);
    if (current !== generation) return;
    if (text !== null) {
      const entries = readFile(text, owner, appVersion);
      if (entries) fill(entries.filter((entry) => policy(entry.key) !== null));
      else void remove();
    }
    restored = true;
    unsubscribe = client.getQueryCache().subscribe((event) => {
      const relevant =
        event.type === 'removed' ||
        (event.type === 'updated' && (event.action.type === 'success' || event.action.type === 'error'));
      if (relevant && policy(event.query.queryKey)) schedule();
    });
    // What was loaded while the storage was being read.
    schedule();
  }

  function fill(entries: Entry[]): void {
    notifyManager.batch(() => {
      for (const { key, data, updatedAt } of entries) {
        if (client.getQueryData(key) !== undefined) continue;
        client.setQueryData(key, data, { updatedAt });
        const query = client.getQueryCache().find({ queryKey: key, exact: true });
        // However recent it is, it's refreshed as soon as a screen uses it.
        query?.invalidate();
        saved.set(hashKey(key), { key, updatedAt, data: query?.state.data });
        restoredAt.set(hashKey(key), updatedAt);
      }
    });
  }

  function schedule(): void {
    if (timer) return;
    const { saveDelay, saveInterval } = SAVED_LIMITS;
    const since = Date.now();
    const saveOnceLoaded = () => {
      // Answers still on their way are saved along, unless they take too long.
      const loading = client.isFetching({ predicate: ({ queryKey }) => policy(queryKey) !== null }) > 0;
      if (loading && Date.now() - since < saveInterval) timer = setTimeout(saveOnceLoaded, saveDelay);
      else void save();
    };
    timer = setTimeout(saveOnceLoaded, Math.max(saveDelay, savedAt + saveInterval - since));
  }

  function loadedEntries(): Map<string, Entry> {
    const entries = new Map<string, Entry>();
    for (const { queryKey, queryHash, state } of client.getQueryCache().getAll()) {
      if (state.data === undefined || !policy(queryKey) || isGone(state.error)) continue;
      entries.set(queryHash, { key: queryKey, updatedAt: state.dataUpdatedAt, data: state.data });
    }
    return entries;
  }

  async function save(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = null;
    if (person === null || !restored) return;
    const entries = loadedEntries();
    // A refresh that changed nothing keeps the same object.
    const same =
      entries.size === saved.size &&
      [...entries].every(([hash, { data, updatedAt }]) => {
        const old = saved.get(hash);
        return old !== undefined && old.data === data && updatedAt - old.updatedAt < SAVED_LIMITS.renewAfter;
      });
    if (same) return;
    saved = entries;
    savedAt = Date.now();
    const current = generation;
    const text = writeFile(person, appVersion, [...entries.values()], policy);
    try {
      await enqueue(async () => {
        if (current === generation) await storage.setItem(NAME, text);
      });
    } catch {
      // Tried again after the next change.
      if (current === generation) saved = new Map();
    }
  }

  return {
    /**
     * Someone is signed in: fills the empty cache with what was saved for them, then keeps it saved.
     * Done when the data is there, or when that takes too long. Never fails. Calling it again for the
     * same person does nothing more.
     */
    start(next: string): Promise<void> {
      if (next === person) return starting;
      const switched = person !== null;
      leave();
      // Also empties the screens that are open, and loads them again as the new person.
      if (switched) void client.resetQueries();
      person = next;
      starting = atMost(
        restore(next, generation).catch(() => undefined),
        SAVED_LIMITS.restoreTimeout,
      );
      return starting;
    },

    /** Nobody is signed in anymore: removes what was saved, also when a write is under way. */
    end(): Promise<void> {
      leave();
      return atMost(remove(), END_TIMEOUT);
    },

    /** Saves changes that are still waiting, e.g. because the app is being left. */
    async flush(): Promise<void> {
      if (timer) await save();
    },

    /** Whether this data is from an earlier run of the app and hasn't been refreshed yet. */
    isRestored(queryKey: QueryKey, dataUpdatedAt: number): boolean {
      return dataUpdatedAt > 0 && restoredAt.get(hashKey(queryKey)) === dataUpdatedAt;
    },
  };
}

/** You can't see it anymore (left group, removed friend). Any other failed refresh keeps the data. */
function isGone(error: unknown): boolean {
  return isApiError(error) && (error.status === 403 || error.status === 404);
}

function writeFile(person: string, appVersion: string, entries: Entry[], policy: SavedQueriesOptions['policy']): string {
  const ranked = entries
    .map((entry) => ({ entry, rule: policy(entry.key)! }))
    .sort((a, b) => a.rule.priority - b.rule.priority || b.entry.updatedAt - a.entry.updatedAt);
  const texts: string[] = [];
  let room = SAVED_LIMITS.maxCharacters;
  for (const { entry, rule } of ranked) {
    const text = JSON.stringify(entry);
    if (text.length > rule.maxCharacters || text.length > room) continue;
    texts.push(text);
    room -= text.length;
  }
  const head = JSON.stringify({ format: FORMAT, appVersion, person });
  return `${head.slice(0, -1)},"entries":[${texts.join(',')}]}`;
}

/** The entries that may still be shown to this person, or null when none of it is usable. */
function readFile(text: string, person: string, appVersion: string): Entry[] | null {
  try {
    const file = JSON.parse(text) as SavedFile;
    if (file.format !== FORMAT || file.appVersion !== appVersion || file.person !== person) return null;
    const now = Date.now();
    return file.entries.filter(
      ({ key, updatedAt, data }) =>
        Array.isArray(key) &&
        typeof data === 'object' &&
        data !== null &&
        // Not from the future either: the device's clock was changed, so the age is unknown.
        updatedAt <= now &&
        now - updatedAt < SAVED_LIMITS.maxAge,
    );
  } catch {
    return null;
  }
}

function atMost(work: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, ms);
    void work.finally(() => {
      clearTimeout(timeout);
      resolve();
    });
  });
}
