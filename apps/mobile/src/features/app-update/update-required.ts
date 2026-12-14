import { useSyncExternalStore } from 'react';

// Set when the API answers 426: this app version is too old. The root layout then shows only
// the "Update required" screen until the app is updated (the flag lives for this app session).

let updateRequired = false;
const listeners = new Set<() => void>();

export function markUpdateRequired(): void {
  if (updateRequired) return;
  updateRequired = true;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUpdateRequired(): boolean {
  return useSyncExternalStore(subscribe, () => updateRequired);
}
