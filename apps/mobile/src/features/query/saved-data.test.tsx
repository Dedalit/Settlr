import type { DashboardResponse } from '@settlr/api-types';
import type { Session } from '@supabase/supabase-js';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, useEffect, type ReactNode } from 'react';

import { queryKeys } from '@/features/api/endpoints';
import { AuthProvider, useAuth } from '@/features/auth/auth-provider';
import { clearEncryptedStorage, encryptedStorage } from '@/features/auth/encrypted-storage';
import { useDashboard } from '@/features/dashboard/hooks';

import { queryClient } from './query-client';
import { savePolicy, savedData, withoutRestored } from './saved-data';

// The real storage, encryption wrapper, query client and AuthProvider; only the native modules, the
// Supabase client and the API are replaced.

// Node's, for the fake encryption: the app's types don't include Node.
const mockBuffer = (globalThis as any).Buffer;

const mockStore = new Map<string, string>();
const mockSecure = new Map<string, string>();
/** Set to hold an encryption that has begun, as when a write is under way. */
let mockEncrypting: Promise<void> | null = null;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStore.set(key, value),
    removeItem: async (key: string) => void mockStore.delete(key),
    getAllKeys: async () => [...mockStore.keys()],
    multiRemove: async (keys: string[]) => keys.forEach((key) => mockStore.delete(key)),
  },
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockSecure.set(key, value),
  deleteItemAsync: async (key: string) => void mockSecure.delete(key),
}));
jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual('node:crypto');
  const key = (hex: string) => ({ raw: mockBuffer.from(hex, 'hex'), encoded: async () => hex });
  return {
    AESEncryptionKey: {
      import: async (hex: string) => key(hex),
      generate: async () => key(crypto.randomBytes(32).toString('hex')),
    },
    AESSealedData: { fromCombined: (text: string) => mockBuffer.from(text, 'base64') },
    aesEncryptAsync: async (bytes: Uint8Array, { raw }: { raw: unknown }) => {
      await mockEncrypting;
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', raw, iv);
      const sealed = mockBuffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
      return { combined: async () => sealed.toString('base64') };
    },
    aesDecryptAsync: async (sealed: any, { raw }: { raw: unknown }) => {
      const cipher = crypto.createDecipheriv('aes-256-gcm', raw, sealed.subarray(0, 12));
      cipher.setAuthTag(sealed.subarray(-16));
      return new Uint8Array(mockBuffer.concat([cipher.update(sealed.subarray(12, -16)), cipher.final()]));
    },
  };
});
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: () => () => {} } }));
jest.mock('@/features/notifications/device', () => ({
  deviceNotifications: { signOut: async () => undefined, sessionEnded: async () => undefined },
}));
jest.mock('@/features/widget/balance-widget', () => ({ balanceWidget: { setPerson: () => undefined, refresh: async () => undefined } }));
jest.mock('@/features/api/api', () => ({ api: { get: () => new Promise(() => undefined) } }));

// The renderer that jest-expo brings along (not installed for the app itself).
interface Root {
  render(element: ReactNode): void;
  unmount(): void;
}
const { resolve } = require as unknown as { resolve(name: string, options?: { paths: string[] }): string };
const { createRoot } = jest.requireActual<{ createRoot: () => Root }>(
  resolve('test-renderer', { paths: [resolve('jest-expo/package.json')] }),
);

type Listener = (event: string, session: Session | null) => void;
const mockAuth = {
  session: null as Session | null,
  listeners: new Set<Listener>(),
  emit(event: string, session: Session | null) {
    mockAuth.session = session;
    mockAuth.listeners.forEach((listener) => listener(event, session));
  },
};
jest.mock('@/features/auth/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: mockAuth.session }, error: null }),
      onAuthStateChange: (listener: Listener) => {
        mockAuth.listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => mockAuth.listeners.delete(listener) } } };
      },
      signOut: async () => mockAuth.emit('SIGNED_OUT', null),
      startAutoRefresh: async () => undefined,
      stopAutoRefresh: async () => undefined,
    },
  },
}));

const FILE = 'settlr.enc.saved-queries';
const session = (id: string) => ({ user: { id } }) as Session;
const dashboard = (owedToYou: number): DashboardResponse => ({
  stats: { owedToYou, youOwe: 0, totalBalance: owedToYou, pendingSettls: 0 },
  weeklySpending: [],
  categorySpending: [],
  monthlyOverview: [],
  recentActivity: [],
});
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));

let auth: ReturnType<typeof useAuth>;
/** Everything the app showed, in order. */
let shown: string[] = [];

function Home() {
  const query = useDashboard();
  shown.push(query.data ? `owed ${query.data.stats.owedToYou}` : 'loading');
  return null;
}
function App() {
  const current = useAuth();
  useEffect(() => {
    auth = current;
  }, [current]);
  if (current.status === 'loading') return null;
  if (current.status === 'signedOut') {
    shown.push('sign-in');
    return null;
  }
  return <Home />;
}

const roots: Root[] = [];
/** The app starts: nothing in memory, the storage as it was. */
async function launch() {
  await stop();
  shown = [];
  const root = createRoot();
  roots.push(root);
  await act(async () => 
    root.render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryClientProvider>,
    ),
  );
  await settle();
}
/** The app is killed. */
async function stop() {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  const file = mockStore.get(FILE);
  await savedData.end();
  queryClient.clear();
  if (file !== undefined) mockStore.set(FILE, file);
}

/** Ann used the app, which saved her data. */
async function annUsedTheApp() {
  mockAuth.session = session('ann');
  await launch();
  queryClient.setQueryData(queryKeys.dashboard, dashboard(12));
  await savedData.flush();
  expect(mockStore.has(FILE)).toBe(true);
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await stop();
  await clearEncryptedStorage();
  mockStore.clear();
  mockAuth.session = null;
});

describe('savePolicy', () => {
  it('saves the tabs and the group and friend pages, nothing else', () => {
    const saved = [
      queryKeys.account, queryKeys.dashboard, queryKeys.activity, queryKeys.balancesSummary, queryKeys.friends,
      queryKeys.groupList, queryKeys.groupInvites, queryKeys.group(3), queryKeys.friend(3),
    ];
    for (const key of saved) expect(savePolicy(key)).not.toBeNull();
    const others = [
      ['users', 'search', 'ann'], ['notifications'], [...queryKeys.group(3), 'invites'], queryKeys.groups,
      ['friends', 'x'], ['something', 'new'], [],
    ];
    for (const key of others) expect(savePolicy(key)).toBeNull();
  });
});

it('shows the saved data in the first frame after a restart', async () => {
  await annUsedTheApp();
  await launch();
  expect(shown[0]).toBe('owed 1200');
  expect(shown).not.toContain('loading');
});

it('keeps the saved data encrypted', async () => {
  await annUsedTheApp();
  const raw = mockStore.get(FILE)!;
  for (const text of [raw, mockBuffer.from(raw, 'base64').toString('latin1')]) {
    expect(text).not.toContain('owedToYou');
    expect(text).not.toContain('ann');
  }
});

it.each([
  ['cut off, as if the app was killed while writing', () => mockStore.set(FILE, mockStore.get(FILE)!.slice(0, 100))],
  ['empty', () => mockStore.set(FILE, '')],
  ['written with another key', async () => {
    await clearEncryptedStorageKeepingFile();
  }],
])('starts without the saved data when it is unreadable: %s', async (_name, damage) => {
  await annUsedTheApp();
  await damage();
  await launch();
  expect(shown[0]).toBe('loading');
  expect(mockStore.has(FILE)).toBe(false);
});

async function clearEncryptedStorageKeepingFile() {
  const file = mockStore.get(FILE)!;
  await clearEncryptedStorage();
  await encryptedStorage.setItem('other', 'x');
  mockStore.set(FILE, file);
}

it('removes everything at sign-out, with a write under way', async () => {
  await annUsedTheApp();
  let encrypted: () => void = () => undefined;
  mockEncrypting = new Promise((resolve) => (encrypted = resolve));
  queryClient.setQueryData(queryKeys.dashboard, dashboard(13));
  void savedData.flush();
  await settle();

  let signedOut = false;
  await act(async () => {
    void auth.signOut().then(() => (signedOut = true));
  });
  await settle();
  expect(shown.at(-1)).toBe('sign-in');
  expect(signedOut).toBe(false);

  await act(async () => encrypted());
  mockEncrypting = null;
  await settle();
  expect(signedOut).toBe(true);
  expect([...mockStore.keys()]).toEqual([]);
  // The key went last and nothing made a new one.
  expect(mockSecure.size).toBe(0);
});

it('removes everything when the session is revoked, also after a restart', async () => {
  await annUsedTheApp();
  await act(async () => mockAuth.emit('SIGNED_OUT', null));
  await settle();
  expect(mockStore.has(FILE)).toBe(false);
  expect(shown.at(-1)).toBe('sign-in');

  // Revoked while the app was closed: there is no session at the next start.
  await annUsedTheApp();
  mockAuth.session = null;
  await launch();
  expect(shown).not.toContain('owed 1200');
  expect(mockStore.has(FILE)).toBe(false);
});

it('never shows Ann to Bob: after signing out, and after a restart as Bob', async () => {
  await annUsedTheApp();
  await act(async () => auth.signOut());
  shown = [];
  await act(async () => mockAuth.emit('SIGNED_IN', session('bob')));
  await settle();
  expect(shown).toContain('loading');
  expect(shown).not.toContain('owed 1200');

  await act(async () => mockAuth.emit('SIGNED_OUT', null));
  await annUsedTheApp();
  mockAuth.session = session('bob');
  await launch();
  expect(shown).toContain('loading');
  expect(shown).not.toContain('owed 1200');
  expect(mockStore.has(FILE)).toBe(false);
});

it('makes forms about money wait until restored data is refreshed', async () => {
  await annUsedTheApp();
  await launch();
  const read = () => {
    const { data, dataUpdatedAt, error, status, fetchStatus } = queryClient.getQueryState(queryKeys.dashboard)!;
    const query = { data, dataUpdatedAt, error, status, fetchStatus, isFetching: false, refetch: jest.fn() };
    return withoutRestored(queryKeys.dashboard, query as unknown as Parameters<typeof withoutRestored>[1]);
  };
  expect(read()).toMatchObject({ data: undefined, status: 'pending' });
  queryClient.setQueryData(queryKeys.dashboard, dashboard(12));
  expect(read()).toMatchObject({ data: dashboard(12), status: 'success' });
});
