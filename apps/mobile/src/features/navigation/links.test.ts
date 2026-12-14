import { getLinkingConfig } from 'expo-router/build/getLinkingConfig';
import { getRoutes } from 'expo-router/build/getRoutes';
import requireContext from 'expo-router/build/testing-library/require-context-ponyfill';

import { redirectSystemPath } from '@/app/+native-intent';

import { isShowing, type LinkTarget, targetFromNotification, targetFromSystemPath, targetHref } from './links';
import { getPendingLink, openLink, subscribePendingLink, takePendingLink } from './pending-link';

const home: LinkTarget = { tab: 'home', id: null };
const activity: LinkTarget = { tab: 'activity', id: null };

describe('targetFromNotification', () => {
  it.each([
    ['/friends', { tab: 'friends', id: null }],
    ['/friends/5', { tab: 'friends', id: 5 }],
    ['/groups', { tab: 'groups', id: null }],
    ['/groups/12', { tab: 'groups', id: 12 }],
    ['/groups/12/', { tab: 'groups', id: 12 }],
    ['/activity', activity],
    ['/', home],
  ])('opens %s', (url, target) => {
    expect(targetFromNotification({ url, type: 'x', notificationId: 1 })).toEqual(target);
  });

  it.each([
    '/friends/0',
    '/friends/-5',
    '/friends/5.5',
    '/friends/abc',
    '/friends/5/edit',
    '/friends/99999999999999999999',
    '/groups/%31',
    '/account',
    '/add-expense',
    '/(app)/(friends)/friends/5',
    '/../friends/5',
    '//evil.example/friends/5',
    'friends/5',
    'settlr://friends/5',
    'https://evil.example/friends/5',
    'javascript:alert(1)',
    '',
    5,
    null,
    undefined,
  ])('leads to Activity for %p', (url) => {
    expect(targetFromNotification({ url })).toEqual(activity);
  });

  it.each([null, undefined, 'text', 5, {}])('leads to Activity without usable data (%p)', (data) => {
    expect(targetFromNotification(data)).toEqual(activity);
  });
});

describe('targetFromSystemPath', () => {
  it.each([
    ['settlr://friends/5', { tab: 'friends', id: 5 }],
    ['settlr:///friends/5', { tab: 'friends', id: 5 }],
    ['SETTLR://groups/7?source=widget', { tab: 'groups', id: 7 }],
    ['settlr://groups', { tab: 'groups', id: null }],
    ['settlr://activity', activity],
    ['/friends/5', { tab: 'friends', id: 5 }],
    ['settlr://', home],
    ['settlr:///', home],
    ['', home],
    ['settlr://account', home],
    ['settlr://friends/0', home],
    ['https://settlr.example/friends/5', home],
  ])('%s', (path, target) => {
    expect(targetFromSystemPath(path)).toEqual(target);
  });
});

describe('targetHref', () => {
  it('names the tab, because /friends/5 alone exists in all four', () => {
    expect(targetHref({ tab: 'friends', id: 5 })).toBe('/(app)/(friends)/friends/5');
    expect(targetHref({ tab: 'groups', id: 5 })).toBe('/(app)/(groups)/groups/5');
    expect(targetHref({ tab: 'friends', id: null })).toBe('/(app)/(friends)/friends');
    expect(targetHref({ tab: 'groups', id: null })).toBe('/(app)/(groups)/groups');
    expect(targetHref(activity)).toBe('/(app)/(activity)/activity');
    expect(targetHref(home)).toBe('/(app)/(home)');
  });
});

describe('redirectSystemPath', () => {
  afterEach(() => takePendingLink());

  it('starts the app on Home and remembers where the link leads', () => {
    expect(redirectSystemPath({ path: 'settlr://friends/5', initial: true })).toBe('/');
    expect(takePendingLink()).toEqual({ tab: 'friends', id: 5 });
    expect(takePendingLink()).toBeNull();
  });

  it('has nothing to open on a normal start', () => {
    expect(redirectSystemPath({ path: 'settlr:///', initial: true })).toBe('/');
    expect(takePendingLink()).toBeNull();
  });

  it('keeps links away from the router while the app runs', () => {
    expect(redirectSystemPath({ path: 'settlr://groups/7', initial: false })).toBeNull();
    expect(takePendingLink()).toEqual({ tab: 'groups', id: 7 });
    expect(redirectSystemPath({ path: 'settlr://', initial: false })).toBeNull();
    expect(takePendingLink()).toEqual(home);
  });
});

describe('isShowing', () => {
  const at = (tab: string, name: string, params?: object) => ({
    index: 0,
    routes: [
      {
        name: '__root',
        state: {
          index: 0,
          routes: [
            {
              name: '(app)',
              state: {
                index: 1,
                routes: [
                  { name: '(home)' },
                  { name: tab, state: { index: 1, routes: [{ name: 'friends/index' }, { name, params }] } },
                ],
              },
            },
          ],
        },
      },
    ],
  });
  const friend: LinkTarget = { tab: 'friends', id: 5 };

  it('is true for the same friend in the Friends tab only', () => {
    expect(isShowing(at('(friends)', 'friends/[id]', { id: '5' }), friend)).toBe(true);
    expect(isShowing(at('(friends)', 'friends/[id]', { id: '6' }), friend)).toBe(false);
    expect(isShowing(at('(home)', 'friends/[id]', { id: '5' }), friend)).toBe(false);
    expect(isShowing(at('(friends)', 'groups/[id]', { id: '5' }), friend)).toBe(false);
    expect(isShowing(at('(friends)', 'friends/index'), friend)).toBe(false);
  });

  it('is false with a sheet open, for a whole tab, and before anything is shown', () => {
    const sheet = { index: 1, routes: [...at('(friends)', 'friends/[id]', { id: '5' }).routes, { name: 'account' }] };
    expect(isShowing(sheet, friend)).toBe(false);
    expect(isShowing(at('(friends)', 'friends/index'), { tab: 'friends', id: null })).toBe(false);
    expect(isShowing(undefined, friend)).toBe(false);
  });
});

// The app's real route files, resolved by expo-router itself: fails when a screen is moved or
// renamed and the links aren't.
describe("the app's routes", () => {
  // Only the file names: the screens themselves aren't loaded. Jest runs in the project's folder.
  const { keys, resolve, id } = requireContext('src/app');
  const context = Object.assign(() => ({ default: () => null }), { keys, resolve, id });

  function open(href: string): { path: string[]; params: unknown } {
    const routes = getRoutes(context);
    if (!routes) throw new Error('No routes');
    const linking = getLinkingConfig(routes, context, {
      metaOnly: false,
      skipGenerated: true,
      sitemap: false,
      notFound: false,
    });
    const path: string[] = [];
    let params: unknown;
    type Parsed = { index?: number; routes: { name: string; params?: object; state?: Parsed }[] };
    let state = linking.getStateFromPath(href, linking.config as never) as Parsed | undefined;
    while (state) {
      const route = state.routes[state.index ?? state.routes.length - 1];
      if (!route) break;
      path.push(route.name);
      params = route.params;
      state = route.state;
    }
    return { path, params };
  }

  it.each([
    [home, ['(app)', '(home)', 'index']],
    [activity, ['(app)', '(activity)', 'activity']],
    [{ tab: 'groups', id: null }, ['(app)', '(groups)', 'groups/index']],
    [{ tab: 'friends', id: null }, ['(app)', '(friends)', 'friends/index']],
    [{ tab: 'groups', id: 7 }, ['(app)', '(groups)', 'groups/[id]']],
    [{ tab: 'friends', id: 5 }, ['(app)', '(friends)', 'friends/[id]']],
  ] as [LinkTarget, string[]][])('%j opens in its own tab', (target, expected) => {
    const { path, params } = open(String(targetHref(target)));
    expect(path.slice(-3)).toEqual(expected);
    if (target.id !== null) expect(params).toMatchObject({ id: String(target.id) });
  });

  it('needs the tab in the path: /friends/5 alone opens somewhere else', () => {
    expect(open('/friends/5').path).not.toContain('(friends)');
  });
});

describe('pending-link', () => {
  afterEach(() => takePendingLink());

  it('keeps the newest link, tells listeners, and gives it out once', () => {
    const listener = jest.fn();
    const unsubscribe = subscribePendingLink(listener);
    openLink({ tab: 'friends', id: 5 });
    openLink({ tab: 'groups', id: 7 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getPendingLink()).toEqual({ tab: 'groups', id: 7 });
    expect(takePendingLink()).toEqual({ tab: 'groups', id: 7 });
    expect(takePendingLink()).toBeNull();
    unsubscribe();
    openLink(home);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
