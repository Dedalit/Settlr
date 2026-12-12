import { targetFromSystemPath } from '@/features/navigation/links';
import { openLink } from '@/features/navigation/pending-link';

/**
 * Links the system opens the app with (settlr://friends/5, from the widget). The router never gets
 * them: it would open the first tab that has the route, and forget them while you're signed out.
 * useOpenLinks opens the right tab instead.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    const target = targetFromSystemPath(path);
    // A normal start also comes through here, as the link "/": the app starts on Home anyway.
    if (!initial || target.tab !== 'home') openLink(target);
  } catch {
    // A link must never stop the app from starting.
  }
  return initial ? '/' : null;
}
