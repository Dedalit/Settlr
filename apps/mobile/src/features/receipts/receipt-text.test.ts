import type * as ReceiptText from '../../../modules/receipt-text';

// The app's wrapper around its own native module (modules/receipt-text).

const mockNative: { current: { recognizeText: jest.Mock } | null } = { current: null };
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockNative.current }));

function load(native: { recognizeText: jest.Mock } | null): typeof ReceiptText {
  mockNative.current = native;
  let loaded!: typeof ReceiptText;
  jest.isolateModules(() => {
    loaded = jest.requireActual<typeof ReceiptText>('../../../modules/receipt-text');
  });
  return loaded;
}

it('is safe to import without the native code, and says so', async () => {
  const { isReceiptTextAvailable, recognizeText } = load(null);
  expect(isReceiptTextAvailable()).toBe(false);
  await expect(recognizeText('file:///a.jpg')).rejects.toMatchObject({ name: 'ReceiptTextError', code: 'not-available' });
});

it('passes the photo and the part of it on', async () => {
  const page = { width: 1, height: 1, lines: [] };
  const recognize = jest.fn().mockResolvedValue(page);
  const { isReceiptTextAvailable, recognizeText } = load({ recognizeText: recognize });
  expect(isReceiptTextAvailable()).toBe(true);
  await expect(recognizeText('file:///a.jpg')).resolves.toBe(page);
  expect(recognize).toHaveBeenLastCalledWith('file:///a.jpg', null);
  await recognizeText('file:///a.jpg', { x: 0.1, y: 0.2, width: 0.3, height: 0.4 });
  expect(recognize).toHaveBeenLastCalledWith('file:///a.jpg', [0.1, 0.2, 0.3, 0.4]);
});

it.each([
  ['ERR_UNREADABLE_IMAGE', 'unreadable-image'],
  ['ERR_RECOGNITION_FAILED', 'failed'],
  [undefined, 'failed'],
])('%p is a %p error', async (native, code) => {
  const { recognizeText } = load({ recognizeText: jest.fn().mockRejectedValue(Object.assign(new Error('native'), { code: native })) });
  await expect(recognizeText('file:///a.jpg')).rejects.toMatchObject({ code });
});
