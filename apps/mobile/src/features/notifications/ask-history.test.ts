import { canAsk, recordAsked, recordSystemAsked } from './ask-history';
import { ASK_AGAIN_AFTER_MS } from './ask-policy';

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStorage.set(key, value),
  },
}));

// The launch arguments; this native module doesn't exist in Jest.
const mockSettings: Record<string, unknown> = {};
jest.mock('react-native/Libraries/Settings/Settings', () => ({
  __esModule: true,
  default: { get: (key: string) => mockSettings[key] },
}));

const mockReadPermission = jest.fn(async () => 'askable');
jest.mock('./permission', () => ({ readPermission: () => mockReadPermission() }));

const NOW = Date.UTC(2026, 11, 12);

beforeEach(() => {
  mockStorage.clear();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => jest.restoreAllMocks());

it('asks at first, not after it was shown, again after 30 days, and then never', async () => {
  expect(await canAsk()).toBe(true);
  await recordAsked();
  expect(await canAsk()).toBe(false);
  jest.mocked(Date.now).mockReturnValue(NOW + ASK_AGAIN_AFTER_MS);
  expect(await canAsk()).toBe(true);
  await recordAsked();
  jest.mocked(Date.now).mockReturnValue(NOW + 10 * ASK_AGAIN_AFTER_MS);
  expect(await canAsk()).toBe(false);
});

it('keeps both when the sheet is shown and answered at once', async () => {
  await Promise.all([recordAsked(), recordSystemAsked()]);
  expect(JSON.parse([...mockStorage.values()][0] ?? '')).toEqual({ count: 1, lastAt: NOW, systemAsked: true });
});

it("doesn't ask when the permission was already decided", async () => {
  mockReadPermission.mockResolvedValueOnce('blocked');
  expect(await canAsk()).toBe(false);
});

it('stays quiet in Maestro flows that turn it off', async () => {
  mockSettings.notificationAsk = 'off';
  expect(await canAsk()).toBe(false);
  mockSettings.notificationAsk = 'on';
  expect(await canAsk()).toBe(true);
});
