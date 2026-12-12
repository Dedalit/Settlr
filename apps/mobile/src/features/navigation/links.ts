import type { Href } from 'expo-router';

import { parseId } from './params';

// Where a link from outside the app (a notification, the home screen widget, settlr://...) may
// lead. Nothing else is ever opened: an unknown link ends up on Home or Activity.

export type LinkTab = 'home' | 'groups' | 'friends' | 'activity';

export interface LinkTarget {
  tab: LinkTab;
  /** A group or a friend; null for the tab's own screen. */
  id: number | null;
}

export const HOME: LinkTarget = { tab: 'home', id: null };
export const ACTIVITY: LinkTarget = { tab: 'activity', id: null };

const SCHEME = /^settlr:\/\//i;
const PATH = /^\/?(?:(groups|friends)(?:\/(\d+))?|(activity))?\/?$/;

/** "/friends", "/friends/5", "/groups", "/groups/5", "/activity" or "/"; null for anything else. */
export function parsePath(path: string): LinkTarget | null {
  const match = PATH.exec(path.split(/[?#]/, 1)[0] ?? '');
  if (!match) return null;
  const [, list, id, activity] = match;
  if (activity) return ACTIVITY;
  if (list !== 'groups' && list !== 'friends') return HOME;
  if (id === undefined) return { tab: list, id: null };
  const parsed = parseId(id);
  return parsed === null ? null : { tab: list, id: parsed };
}

/** A link the system opened the app with, e.g. "settlr://friends/5". Unknown links lead to Home. */
export function targetFromSystemPath(path: string): LinkTarget {
  return parsePath(path.replace(SCHEME, '')) ?? HOME;
}

/** The `url` in a notification's data, a path. Anything unexpected leads to Activity. */
export function targetFromNotification(data: unknown): LinkTarget {
  const url = typeof data === 'object' && data !== null && 'url' in data ? data.url : undefined;
  if (typeof url !== 'string' || !url.startsWith('/')) return ACTIVITY;
  return parsePath(url) ?? ACTIVITY;
}

/**
 * The full route, with the tab's group: /friends/5 alone exists in all four tabs and would open
 * in the alphabetically first one.
 */
export function targetHref({ tab, id }: LinkTarget): Href {
  switch (tab) {
    case 'home':
      return '/(app)/(home)';
    case 'activity':
      return '/(app)/(activity)/activity';
    case 'groups':
      return id === null ? '/(app)/(groups)/groups' : `/(app)/(groups)/groups/${id}`;
    case 'friends':
      return id === null ? '/(app)/(friends)/friends' : `/(app)/(friends)/friends/${id}`;
  }
}

/** The parts of the navigation state that matter here. */
interface State {
  index?: number;
  routes: readonly { name: string; params?: object; state?: State }[];
}

/** Whether the group or friend is what's on screen, in its own tab and without a sheet over it. */
export function isShowing(state: State | undefined, { tab, id }: LinkTarget): boolean {
  if (id === null) return false;
  let inTab = false;
  for (let current = state; current; ) {
    const route: State['routes'][number] | undefined = current.routes[current.index ?? current.routes.length - 1];
    if (!route) return false;
    if (inTab && !route.state) {
      return (
        route.name === `${tab}/[id]` && !!route.params && 'id' in route.params && String(route.params.id) === String(id)
      );
    }
    if (route.name === `(${tab})`) inTab = true;
    current = route.state;
  }
  return false;
}
