import { type WidgetEntry, NO_DATA, SIGNED_OUT, messageTimeline } from './model';

/** Coming back to the app (or leaving it) refreshes numbers older than this. */
const FRESH_MS = 30_000;

export interface WidgetSyncOptions {
  /** False where there is no widget: then nothing is loaded for it. */
  available: () => boolean;
  /** Replaces everything the widget shows, now and later. May throw. */
  write: (entries: WidgetEntry[]) => void;
  /** Loads the signed-in person's balances as widget entries. */
  load: (signal: AbortSignal) => Promise<WidgetEntry[]>;
  now?: () => number;
}

/**
 * Keeps the widget showing the balances of whoever is signed in, and nobody else's. Nothing here
 * throws or needs waiting for: without a widget, the app works exactly the same.
 */
export function createWidgetSync({ available, write, load, now = Date.now }: WidgetSyncOptions) {
  // undefined: the app just started and doesn't know yet who is signed in.
  let person: string | null | undefined;
  let request: AbortController | null = null;
  /** When the last refresh that worked, or is still on its way, began. */
  let refreshedAt = 0;

  function show(entries: WidgetEntry[]): void {
    try {
      write(entries);
    } catch (error) {
      if (__DEV__) console.warn('Widget not updated:', error);
    }
  }

  /** Loads the balances and shows them. A newer refresh, or signing out, cancels it. */
  async function refresh(): Promise<void> {
    if (!person || !available()) return;
    request?.abort();
    const current = new AbortController();
    request = current;
    refreshedAt = now();
    try {
      const entries = await load(current.signal);
      if (request === current) show(entries);
    } catch {
      // The widget keeps what it has and says how old that is. The next time the app opens or
      // closes tries again.
      if (request === current) refreshedAt = 0;
    } finally {
      if (request === current) request = null;
    }
  }

  return {
    refresh,

    /**
     * For when the app opens or closes: does nothing if the numbers are fresh or on their way. A
     * request that began long ago doesn't count: iOS froze it together with the app.
     */
    async refreshIfOld(): Promise<void> {
      if (now() - refreshedAt < FRESH_MS) return;
      await refresh();
    },

    /**
     * Who is signed in (null: nobody). When that changes, what the widget showed is removed right
     * away, and an answer still on its way for the previous person is ignored.
     */
    setPerson(next: string | null): void {
      if (next === person) return;
      const starting = person === undefined;
      person = next;
      request?.abort();
      request = null;
      refreshedAt = 0;
      if (next === null) {
        show(messageTimeline(SIGNED_OUT, now()));
        return;
      }
      // When the app starts, the widget already has this person's numbers: they stay until the
      // new ones arrive. Nobody else can have signed in without the app clearing it first.
      if (!starting) show(messageTimeline(NO_DATA, now()));
      void refresh();
    },
  };
}
