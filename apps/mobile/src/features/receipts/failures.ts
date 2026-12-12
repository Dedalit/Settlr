import { isApiError } from '@/features/api/errors';

export interface ScanFailure {
  title: string;
  message: string;
  /**
   * What "Try again" does: send the same photo again, go back to take another one, or nothing
   * (no button) because trying again can't help.
   */
  retry: 'same-photo' | 'new-photo' | 'none';
}

const BAD_PHOTO: ScanFailure = {
  title: "Couldn't use that photo",
  message: 'Try another photo, or type the expense instead.',
  retry: 'new-photo',
};

const UNKNOWN: ScanFailure = {
  title: "Couldn't read the receipt",
  message: 'Something went wrong on our side. Try again, or type the expense instead.',
  retry: 'same-photo',
};

/** By the API's error code (see ReceiptScanErrorCode in src/lib/receipts.ts) or the app's own. */
const FAILURES = new Map<string, ScanFailure>(Object.entries({
  receipt_unreadable: {
    title: "Couldn't read the receipt",
    message: 'Try a sharp, well-lit photo that shows the whole receipt, or type the expense instead.',
    retry: 'new-photo',
  },
  invalid_request: BAD_PHOTO,
  unsupported_image_type: BAD_PHOTO,
  image_too_large: {
    title: 'That photo is too large',
    message: 'Try another photo, or type the expense instead.',
    retry: 'new-photo',
  },
  rate_limited: {
    title: 'Too many scans in a row',
    message: 'Wait a minute and try again, or type the expense instead.',
    retry: 'same-photo',
  },
  quota_exceeded: {
    title: 'No scans left today',
    message: 'You can scan more receipts tomorrow. Type this expense instead.',
    retry: 'none',
  },
  scanning_failed: UNKNOWN,
  scanning_unavailable: {
    title: "Scanning isn't available",
    message: "Receipts can't be scanned right now. Type the expense instead.",
    retry: 'none',
  },
  network: {
    title: 'No connection',
    message: "You're offline or the connection dropped. Check it and try again, or type the expense instead.",
    retry: 'same-photo',
  },
  timeout: {
    title: 'This is taking too long',
    message: 'Try again in a moment, or type the expense instead.',
    retry: 'same-photo',
  },
  auth_unavailable: {
    title: "Couldn't check your sign-in",
    message: 'Try again in a moment, or type the expense instead.',
    retry: 'same-photo',
  },
  unauthorized: {
    title: "You're signed out",
    message: 'Sign in again to scan receipts.',
    retry: 'none',
  },
}));

/** The photo itself couldn't be opened or made smaller on the device. */
export const PHOTO_FAILURE: ScanFailure = BAD_PHOTO;

export function scanFailure(error: unknown): ScanFailure {
  if (!isApiError(error)) return UNKNOWN;
  return FAILURES.get(error.code) ?? UNKNOWN;
}
