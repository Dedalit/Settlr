import type { LinkTarget } from './links';

// The screen a tapped notification or link leads to, until the app can show it: right away when
// you're signed in (useOpenLinks), otherwise after signing in. In memory only, so closing the app
// drops it.

let pending: LinkTarget | null = null;
const listeners = new Set<() => void>();

function set(next: LinkTarget | null): void {
  pending = next;
  for (const listener of listeners) listener();
}

/** Opens `target` as soon as possible. A newer link replaces one still waiting. */
export function openLink(target: LinkTarget): void {
  set(target);
}

export function getPendingLink(): LinkTarget | null {
  return pending;
}

/** The waiting link, which then no longer waits. */
export function takePendingLink(): LinkTarget | null {
  const target = pending;
  if (target) set(null);
  return target;
}

export function subscribePendingLink(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
