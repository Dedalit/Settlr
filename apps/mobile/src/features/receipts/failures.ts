import { ReceiptTextError } from '../../../modules/receipt-text';

export interface ScanFailure {
  title: string;
  message: string;
  /** The button that goes back to choosing a photo; null when that can't help. */
  retry: string | null;
}

/** Nothing on the photo looks like a receipt, or the text can't be read. */
export const NOT_A_RECEIPT: ScanFailure = {
  title: "Couldn't read the receipt",
  message: 'Try a sharp, well-lit photo that shows the whole receipt, or type the expense instead.',
  retry: 'Try another photo',
};

export const NOT_AVAILABLE: ScanFailure = {
  title: "Scanning isn't available",
  message: "Receipts can't be read on this device. Type the expense instead.",
  retry: null,
};

const BAD_PHOTO: ScanFailure = {
  title: "Couldn't use that photo",
  message: 'Try another photo, or type the expense instead.',
  retry: 'Try another photo',
};

const UNKNOWN: ScanFailure = {
  title: "Couldn't read the receipt",
  message: 'Something went wrong. Try again, or type the expense instead.',
  retry: 'Try again',
};

export function scanFailure(error: unknown): ScanFailure {
  if (!(error instanceof ReceiptTextError)) return UNKNOWN;
  if (error.code === 'not-available') return NOT_AVAILABLE;
  return error.code === 'unreadable-image' ? BAD_PHOTO : UNKNOWN;
}
