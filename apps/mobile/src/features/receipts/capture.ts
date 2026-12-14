import type * as DocumentScanner from 'expo-document-scanner';
import * as ImagePicker from 'expo-image-picker';
import { AppState, Platform } from 'react-native';

export type CaptureSource = 'camera' | 'library';

export type CaptureResult =
  /** `files` is everything that was written, `uri` included; the caller deletes them. */
  | { kind: 'photo'; uri: string; files: string[] }
  /** The person closed the scanner or the photo picker. */
  | { kind: 'cancelled' }
  | { kind: 'camera-denied' }
  /** No scanner here (simulator, unsupported device) or it failed: choose a photo instead. */
  | { kind: 'no-scanner' }
  /** The photos couldn't be opened. */
  | { kind: 'failed' };

/**
 * iOS can't open the photo picker while the scanner is still closing: the picker would never
 * appear and its promise would never settle.
 */
const SCANNER_CLOSE_MS = 800;
/** After a permission prompt the app needs a moment to become the active app again. */
const PROMPT_CLOSE_MS = 300;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Opens the system document scanner, or reads a photo from the library. Never rejects. */
export function captureReceipt(source: CaptureSource): Promise<CaptureResult> {
  return source === 'camera' ? scanWithCamera() : pickPhoto();
}

async function scanWithCamera(): Promise<CaptureResult> {
  try {
    if (!(await cameraAllowed())) return { kind: 'camera-denied' };
    // JPEG instead of PNG (quality below 1), one page where the scanner supports a limit (Android).
    const { pages } = await loadScanner()({ quality: 0.9, maxNumDocuments: 1 });
    const files = pages.map((page) => page.uri);
    const [uri] = files;
    return uri ? { kind: 'photo', uri, files } : { kind: 'cancelled' };
  } catch (error) {
    if (isCancellation(error)) return { kind: 'cancelled' };
    await delay(SCANNER_CLOSE_MS);
    return { kind: 'no-scanner' };
  }
}

async function pickPhoto(): Promise<CaptureResult> {
  try {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
    if (result.canceled) return { kind: 'cancelled' };
    const files = result.assets.map((asset) => asset.uri);
    const [uri] = files;
    return uri ? { kind: 'photo', uri, files } : { kind: 'cancelled' };
  } catch {
    return { kind: 'failed' };
  }
}

/**
 * Loaded when it's needed: the module reaches for native code as soon as it's imported and throws
 * if that isn't there, which must not stop the app from starting.
 */
function loadScanner(): typeof DocumentScanner.scanDocument {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('expo-document-scanner') as typeof DocumentScanner).scanDocument;
}

/**
 * iOS: asks for the camera before opening the scanner, which shows an empty screen without it.
 * Android: the scanner belongs to Google Play services and needs no permission from this app.
 */
async function cameraAllowed(): Promise<boolean> {
  if (Platform.OS !== 'ios') return true;
  const current = await ImagePicker.getCameraPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const answer = await ImagePicker.requestCameraPermissionsAsync();
  if (answer.granted) await becomeActive();
  return answer.granted;
}

/** Waits (at most 2 seconds) until the permission prompt is gone and the app is active again. */
async function becomeActive(): Promise<void> {
  if (AppState.currentState !== 'active') {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, 2000);
      const subscription = AppState.addEventListener('change', (status) => {
        if (status === 'active') done();
      });
      function done() {
        clearTimeout(timer);
        subscription.remove();
        resolve();
      }
    });
  }
  await delay(PROMPT_CLOSE_MS);
}

/** The scanner rejects with "User cancelled the scan". */
function isCancellation(error: unknown): boolean {
  return error instanceof Error ? /cancel/i.test(error.message) : /cancel/i.test(String(error));
}
