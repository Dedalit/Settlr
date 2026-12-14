import { type LinkTarget, targetFromNotification } from '@/features/navigation/links';

/** A tap on a notification, from expo-notifications' response. */
export interface Tap {
  /** The notification's id. */
  id: string;
  /** False for a notification's own buttons (Settlr has none). */
  opensApp: boolean;
  /** What the API sent along: { url, type, notificationId }. */
  data: unknown;
}

export interface TapDeps {
  /** The last handled notification, kept between starts. */
  loadLast(): Promise<string | null>;
  saveLast(id: string): Promise<void>;
  open(target: LinkTarget, type: string | null): void;
}

/**
 * Handles every tap once. The same tap can be reported twice (as an event and as "the last one"),
 * and Android reports it again when the app is reopened from the list of recent apps.
 */
export function createTapHandler(deps: TapDeps) {
  const handled = new Set<string>();
  const previous = deps.loadLast().catch(() => null);
  return async (tap: Tap): Promise<void> => {
    if (handled.has(tap.id)) return;
    handled.add(tap.id);
    if ((await previous) === tap.id) return;
    void deps.saveLast(tap.id).catch(() => undefined);
    if (tap.opensApp) deps.open(targetFromNotification(tap.data), notificationType(tap.data));
  };
}

/** What a notification is about, e.g. "expense_added" (src/lib/push.ts in the website). */
export function notificationType(data: unknown): string | null {
  const type = typeof data === 'object' && data !== null && 'type' in data ? data.type : undefined;
  return typeof type === 'string' ? type : null;
}
