// The moment to offer notifications: after something happened that people may want to hear about next
// time, once it's finished. Whether to ask at all is decided in ask-policy.ts.

let suggested = false;
const listeners = new Set<() => void>();

/** Call after adding an expense, a friend request, a group invite, or joining a group. */
export function suggestNotifications(): void {
  suggested = true;
  for (const listener of listeners) listener();
}

export function subscribeSuggestion(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** How long nothing must have moved on screen before asking. */
export const QUIET_MS = 1200;

export interface AskTimerDeps {
  /** Nothing is open or being typed, so a question wouldn't interrupt anything. */
  calm(): boolean;
  canAsk(): Promise<boolean>;
  ask(): void;
}

/** Waits for a calm moment after a suggestion, and asks once. */
export function createAskTimer({ calm, canAsk, ask }: AskTimerDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ready = () => suggested && calm();

  async function tryNow(): Promise<void> {
    // Not yet: whatever is in the way calls changed() when it's gone.
    if (!ready()) return;
    const allowed = await canAsk();
    if (!allowed) {
      suggested = false;
      return;
    }
    // Something may have opened meanwhile.
    if (!ready()) return;
    suggested = false;
    ask();
  }

  return {
    /** Something moved on screen, or was suggested: start waiting again. */
    changed(): void {
      clearTimeout(timer);
      if (suggested) timer = setTimeout(() => void tryNow(), QUIET_MS);
    },
    /** The moment has passed. */
    cancel(): void {
      clearTimeout(timer);
      suggested = false;
    },
  };
}
