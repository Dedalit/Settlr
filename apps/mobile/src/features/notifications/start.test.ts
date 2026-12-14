import { api } from '@/features/api/api';
import { takePendingLink } from '@/features/navigation/pending-link';
import { queryClient } from '@/features/query/query-client';

import { deviceNotifications } from './device';
import { startNotifications } from './start';

// The whole start-up with a fake expo-notifications, and what reaches the API at sign-out.

jest.mock('@/features/api/api', () => ({ api: { post: jest.fn(async () => undefined), request: jest.fn(async () => undefined) } }));
jest.mock('@/features/widget/balance-widget', () => ({ balanceWidget: { refresh: jest.fn(), setPerson: jest.fn() } }));
jest.mock('@/features/query/query-client', () => ({
  queryClient: { invalidateQueries: jest.fn(async () => undefined) },
}));

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStorage.set(key, value),
    removeItem: async (key: string) => void mockStorage.delete(key),
  },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.0.0', extra: { eas: { projectId: 'project' } } } },
}));

interface MockNotification {
  request: { identifier: string; content: { data: unknown } };
}
const mockHandlers: {
  tap?: (response: { actionIdentifier: string; notification: MockNotification }) => void;
  received?: (notification: MockNotification) => void;
} = {};
const mockNotifications = {
  DEFAULT_ACTION_IDENTIFIER: 'default',
  setNotificationHandler: jest.fn(() => {
    throw new Error('native trouble');
  }),
  addNotificationResponseReceivedListener: jest.fn((listener) => (mockHandlers.tap = listener)),
  addNotificationReceivedListener: jest.fn((listener) => (mockHandlers.received = listener)),
  addPushTokenListener: jest.fn(),
  getLastNotificationResponse: jest.fn(() => response('cold', { url: '/groups/3', type: 'expense_added' })),
  clearLastNotificationResponse: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted', canAskAgain: true })),
  getDevicePushTokenAsync: jest.fn(async () => ({ type: 'ios', data: 'device' })),
  getExpoPushTokenAsync: jest.fn(async () => ({ type: 'expo', data: 'ExponentPushToken[one]' })),
  dismissAllNotificationsAsync: jest.fn(async () => undefined),
  setBadgeCountAsync: jest.fn(async () => true),
  setAutoServerRegistrationEnabledAsync: jest.fn(async () => undefined),
  unregisterForNotificationsAsync: jest.fn(async () => undefined),
};
jest.mock('expo-notifications', () => mockNotifications);

function response(identifier: string, data: unknown) {
  return { actionIdentifier: 'default', notification: { request: { identifier, content: { data } } } };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it('starts even if something in expo-notifications fails, and opens the tap that started the app', async () => {
  expect(() => startNotifications()).not.toThrow();
  expect(mockNotifications.setNotificationHandler).toHaveBeenCalled();
  await settle();
  expect(takePendingLink()).toEqual({ tab: 'groups', id: 3 });
  expect(mockNotifications.clearLastNotificationResponse).toHaveBeenCalled();
});

it('opens taps while the app runs, each once', async () => {
  mockHandlers.tap?.(response('warm', { url: '/friends/5', type: 'friend_request_accepted' }));
  await settle();
  expect(takePendingLink()).toEqual({ tab: 'friends', id: 5 });
  mockHandlers.tap?.(response('warm', { url: '/friends/5', type: 'friend_request_accepted' }));
  await settle();
  expect(takePendingLink()).toBeNull();
});

it('reloads what a notification is about when it arrives', () => {
  const invalidated = () =>
    jest.mocked(queryClient.invalidateQueries).mock.calls.map(([filters]) => filters?.queryKey?.join('/'));
  jest.mocked(queryClient.invalidateQueries).mockClear();
  mockHandlers.received?.(response('x', { url: '/friends', type: 'friend_request' }).notification);
  expect(invalidated()).toEqual(['notifications', 'friends', 'activity']);

  jest.mocked(queryClient.invalidateQueries).mockClear();
  mockHandlers.received?.(response('y', { url: '/groups', type: 'group_invite' }).notification);
  expect(invalidated()).toEqual(expect.arrayContaining(['notifications', 'groups', 'activity']));

  jest.mocked(queryClient.invalidateQueries).mockClear();
  mockHandlers.received?.(response('z', { url: '/groups/3', type: 'expense_added' }).notification);
  expect(invalidated()).toEqual(
    expect.arrayContaining(['notifications', 'groups', 'friends', 'dashboard', 'activity', 'balances/summary']),
  );
});

it('registers after signing in and removes the token before signing out', async () => {
  await deviceNotifications.signedIn('ana');
  expect(api.post).toHaveBeenCalledWith(
    '/api/push/tokens',
    { token: 'ExponentPushToken[one]', platform: 'ios' },
    expect.anything(),
  );
  await deviceNotifications.signOut();
  expect(api.request).toHaveBeenCalledWith(
    '/api/push/tokens',
    expect.objectContaining({ method: 'DELETE', body: { token: 'ExponentPushToken[one]' } }),
  );
  await settle();
  expect(mockNotifications.dismissAllNotificationsAsync).toHaveBeenCalled();
  expect(mockNotifications.setBadgeCountAsync).toHaveBeenLastCalledWith(0);
  expect(mockNotifications.unregisterForNotificationsAsync).not.toHaveBeenCalled();
});

it('never writes the token to the log', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  mockNotifications.getExpoPushTokenAsync.mockRejectedValueOnce(
    Object.assign(new Error('failed for ExponentPushToken[one]'), { code: 'ERR_NOTIFICATIONS_SERVER_ERROR' }),
  );
  await deviceNotifications.signedIn('ben');
  const logged = log.mock.calls.flat().join(' ');
  expect(logged).toContain('ERR_NOTIFICATIONS_SERVER_ERROR');
  expect(logged).not.toContain('PushToken[');
  log.mockRestore();
});
