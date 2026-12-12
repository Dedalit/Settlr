import type { ApiClient } from '@/features/api/client';

import type { ReceiptImage } from './image';
import { RECEIPT_SCAN_FIELD, RECEIPT_SCAN_PATH, type ReceiptScanResponse } from './scan-types';

/** The upload plus up to two attempts of 30 seconds on the server. */
export const RECEIPT_SCAN_TIMEOUT_MS = 75_000;

/**
 * The multipart body. Expo's fetch accepts parts with a `bytes()` method (like expo-file-system's
 * File) and calls it for every attempt, so a request resent after a 401 carries the photo again.
 */
export function receiptForm(image: ReceiptImage): FormData {
  const form = new FormData();
  form.append(RECEIPT_SCAN_FIELD, {
    name: image.name,
    type: image.type,
    bytes: async () => image.bytes,
  } as unknown as Blob);
  return form;
}

/** Uploads the photo and returns what could be read from it. */
export function uploadReceipt(
  client: Pick<ApiClient, 'post'>,
  image: ReceiptImage,
  signal: AbortSignal,
): Promise<ReceiptScanResponse> {
  return client.post<ReceiptScanResponse>(RECEIPT_SCAN_PATH, receiptForm(image), {
    signal,
    timeoutMs: RECEIPT_SCAN_TIMEOUT_MS,
  });
}
