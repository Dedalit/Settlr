// The request and response of POST /api/receipts/scan, copied from src/lib/receipts.ts on the website
// (that file also holds the server's code, which doesn't compile under this project's stricter
// TypeScript settings). Keep them in step.
import type { ExpenseCategory } from '@settlr/api-types';

export const RECEIPT_SCAN_PATH = '/api/receipts/scan';
/** The one file part of the multipart request. */
export const RECEIPT_SCAN_FIELD = 'image';
export const RECEIPT_SCAN_MAX_BYTES = 5 * 1024 * 1024;
/** Photos are made smaller so that their longest edge is at most this many pixels. */
export const RECEIPT_SCAN_MAX_EDGE_PX = 1568;

/** Any field can be null when it couldn't be read with confidence. */
export interface ScannedReceipt {
  /** At most 80 characters. */
  description: string | null;
  /** In `currency`, which may not be euros. */
  total: number | null;
  /** ISO 4217 code, e.g. "EUR". */
  currency: string | null;
  /** YYYY-MM-DD. */
  date: string | null;
  category: ExpenseCategory | null;
}

/** Warnings from a newer API that this version doesn't know are ignored. */
export type ReceiptScanWarning = 'currency_not_eur' | 'total_missing' | 'date_ignored' | (string & {});

export interface ReceiptScanResponse {
  success: true;
  receipt: ScannedReceipt;
  warnings: ReceiptScanWarning[];
}
