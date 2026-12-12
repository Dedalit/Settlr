import type * as Consent from './consent';

const mockStorage = new Map<string, string>();
const mockGetItem = jest.fn(async (key: string) => mockStorage.get(key) ?? null);
const mockSetItem = jest.fn(async (key: string, value: string) => void mockStorage.set(key, value));
const mockRemoveItem = jest.fn(async (key: string) => void mockStorage.delete(key));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockGetItem(key),
    setItem: (key: string, value: string) => mockSetItem(key, value),
    removeItem: (key: string) => mockRemoveItem(key),
  },
}));

/** The module as it is right after the app starts (nothing in memory). */
function start(): typeof Consent {
  let module!: typeof Consent;
  jest.isolateModules(() => {
    module = jest.requireActual<typeof Consent>('./consent');
  });
  return module;
}

beforeEach(() => {
  mockStorage.clear();
  jest.clearAllMocks();
});

it('asks until someone agrees, then remembers it after a restart', async () => {
  let consent = start();
  expect(consent.receiptConsent('ann')).toBeNull();
  await expect(consent.loadReceiptConsent('ann')).resolves.toBe(false);
  expect(consent.receiptConsent('ann')).toBe(false);

  await consent.giveReceiptConsent('ann');
  expect(consent.receiptConsent('ann')).toBe(true);

  consent = start();
  await expect(consent.loadReceiptConsent('ann')).resolves.toBe(true);
});

it('is per account', async () => {
  const consent = start();
  await consent.giveReceiptConsent('ann');
  await expect(consent.loadReceiptConsent('ben')).resolves.toBe(false);
  await expect(consent.loadReceiptConsent(null)).resolves.toBe(false);
  expect([...mockStorage.keys()]).toEqual(['settlr.receipt-consent.v1.ann']);
});

it('asks again after it was withdrawn, also after a restart', async () => {
  let consent = start();
  await consent.giveReceiptConsent('ann');
  await consent.withdrawReceiptConsent('ann');
  await expect(consent.loadReceiptConsent('ann')).resolves.toBe(false);
  consent = start();
  await expect(consent.loadReceiptConsent('ann')).resolves.toBe(false);
  expect(mockStorage.size).toBe(0);
});

it('counts as no when the storage cannot be read', async () => {
  const consent = start();
  mockGetItem.mockRejectedValueOnce(new Error('disk'));
  await expect(consent.loadReceiptConsent('ann')).resolves.toBe(false);
});

it('holds until the app closes when it cannot be stored', async () => {
  const consent = start();
  mockSetItem.mockRejectedValueOnce(new Error('disk full'));
  await consent.giveReceiptConsent('ann');
  await expect(consent.loadReceiptConsent('ann')).resolves.toBe(true);
});

it('stays on, and can be withdrawn again, when withdrawing cannot be stored', async () => {
  const consent = start();
  await consent.giveReceiptConsent('ann');
  mockRemoveItem.mockRejectedValueOnce(new Error('disk'));
  await expect(consent.withdrawReceiptConsent('ann')).rejects.toThrow('disk');
  // What the screen says is what a restart would find.
  expect(consent.receiptConsent('ann')).toBe(true);
  await expect(start().loadReceiptConsent('ann')).resolves.toBe(true);

  await consent.withdrawReceiptConsent('ann');
  expect(consent.receiptConsent('ann')).toBe(false);
  await expect(start().loadReceiptConsent('ann')).resolves.toBe(false);
});

it('an answer given while the storage is read wins', async () => {
  const consent = start();
  let finish!: (value: string | null) => void;
  mockGetItem.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
  const loading = consent.loadReceiptConsent('ann');
  await consent.giveReceiptConsent('ann');
  finish(null);
  await expect(loading).resolves.toBe(true);
});

it('tells the screens about changes', async () => {
  const consent = start();
  const listener = jest.fn();
  const unsubscribe = consent.subscribeReceiptConsent(listener);
  await consent.giveReceiptConsent('ann');
  await consent.withdrawReceiptConsent('ann');
  expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();
  await consent.giveReceiptConsent('ann');
  expect(listener).toHaveBeenCalledTimes(2);
});
