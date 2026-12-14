import { AppState, Platform } from 'react-native';

import { captureReceipt } from './capture';

const mockScanDocument = jest.fn();
const mockLaunchLibrary = jest.fn();
const mockGetPermission = jest.fn();
const mockRequestPermission = jest.fn();

jest.mock('expo-document-scanner', () => ({ scanDocument: (options: unknown) => mockScanDocument(options) }));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (options: unknown) => mockLaunchLibrary(options),
  getCameraPermissionsAsync: () => mockGetPermission(),
  requestCameraPermissionsAsync: () => mockRequestPermission(),
}));

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers();
  mockGetPermission.mockResolvedValue({ granted: true, canAskAgain: true });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function settle<T>(promise: Promise<T>): Promise<T> {
  await jest.advanceTimersByTimeAsync(5000);
  return promise;
}

describe('the scanner', () => {
  it('returns the first page and lists all of them', async () => {
    mockScanDocument.mockResolvedValue({ pages: [{ uri: 'file:///a.jpg' }, { uri: 'file:///b.jpg' }] });
    await expect(captureReceipt('camera')).resolves.toEqual({
      kind: 'photo',
      uri: 'file:///a.jpg',
      files: ['file:///a.jpg', 'file:///b.jpg'],
    });
    // JPEG, one page, no base64, PDF or gallery import.
    expect(mockScanDocument).toHaveBeenCalledWith({ quality: 0.9, maxNumDocuments: 1 });
  });

  it.each(['User cancelled the scan.', 'User cancelled the scan (resultCode=0).'])('"%s" is silent', async (message) => {
    mockScanDocument.mockRejectedValue(new Error(message));
    await expect(captureReceipt('camera')).resolves.toEqual({ kind: 'cancelled' });
  });

  it('treats a scan without pages as cancelled', async () => {
    mockScanDocument.mockResolvedValue({ pages: [] });
    await expect(captureReceipt('camera')).resolves.toEqual({ kind: 'cancelled' });
  });

  it('is missing in the simulator; waits until it has closed', async () => {
    mockScanDocument.mockRejectedValue(new Error('AVFoundationErrorDomain -11800'));
    const done = jest.fn();
    void captureReceipt('camera').then(done);
    await jest.advanceTimersByTimeAsync(700);
    expect(done).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(200);
    expect(done).toHaveBeenCalledWith({ kind: 'no-scanner' });
  });

  it('a scanner that throws right away is missing too', async () => {
    mockScanDocument.mockImplementation(() => {
      throw new Error('A scan is already in progress.');
    });
    await expect(settle(captureReceipt('camera'))).resolves.toEqual({ kind: 'no-scanner' });
  });
});

describe('camera permission', () => {
  it('is asked for once and then waits for the prompt to go', async () => {
    mockGetPermission.mockResolvedValue({ granted: false, canAskAgain: true });
    mockRequestPermission.mockResolvedValue({ granted: true, canAskAgain: true });
    mockScanDocument.mockResolvedValue({ pages: [{ uri: 'file:///a.jpg' }] });
    const result = captureReceipt('camera');
    await jest.advanceTimersByTimeAsync(200);
    expect(mockScanDocument).not.toHaveBeenCalled();
    await expect(settle(result)).resolves.toMatchObject({ kind: 'photo' });
  });

  it('waits until the app is active again, but not forever', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'inactive', configurable: true });
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove } as never);
    mockGetPermission.mockResolvedValue({ granted: false, canAskAgain: true });
    mockRequestPermission.mockResolvedValue({ granted: true, canAskAgain: true });
    mockScanDocument.mockResolvedValue({ pages: [{ uri: 'file:///a.jpg' }] });
    const result = captureReceipt('camera');
    await jest.advanceTimersByTimeAsync(1900);
    expect(mockScanDocument).not.toHaveBeenCalled();
    await expect(settle(result)).resolves.toMatchObject({ kind: 'photo' });
    expect(remove).toHaveBeenCalled();
  });

  it('refused now or earlier: no scanner', async () => {
    mockGetPermission.mockResolvedValue({ granted: false, canAskAgain: true });
    mockRequestPermission.mockResolvedValue({ granted: false, canAskAgain: false });
    await expect(captureReceipt('camera')).resolves.toEqual({ kind: 'camera-denied' });

    mockGetPermission.mockResolvedValue({ granted: false, canAskAgain: false });
    mockRequestPermission.mockClear();
    await expect(captureReceipt('camera')).resolves.toEqual({ kind: 'camera-denied' });
    expect(mockRequestPermission).not.toHaveBeenCalled();
    expect(mockScanDocument).not.toHaveBeenCalled();
  });

  it("isn't needed on Android", async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockScanDocument.mockResolvedValue({ pages: [{ uri: 'file:///a.jpg' }] });
    await expect(captureReceipt('camera')).resolves.toMatchObject({ kind: 'photo' });
    expect(mockGetPermission).not.toHaveBeenCalled();
  });
});

describe('the photo picker', () => {
  it('returns the chosen photo without asking for a permission', async () => {
    mockLaunchLibrary.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///p.heic' }] });
    await expect(captureReceipt('library')).resolves.toEqual({
      kind: 'photo',
      uri: 'file:///p.heic',
      files: ['file:///p.heic'],
    });
    expect(mockLaunchLibrary).toHaveBeenCalledWith({ mediaTypes: ['images'] });
    expect(mockGetPermission).not.toHaveBeenCalled();
  });

  it('closing it is silent; an error is not', async () => {
    mockLaunchLibrary.mockResolvedValue({ canceled: true, assets: null });
    await expect(captureReceipt('library')).resolves.toEqual({ kind: 'cancelled' });
    mockLaunchLibrary.mockRejectedValue(new Error('no view controller'));
    await expect(captureReceipt('library')).resolves.toEqual({ kind: 'failed' });
  });
});
