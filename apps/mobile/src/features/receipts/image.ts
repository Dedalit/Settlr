import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { ApiError } from '@/features/api/errors';

import { deleteFiles } from './files';
import { RECEIPT_SCAN_MAX_BYTES, RECEIPT_SCAN_MAX_EDGE_PX } from './scan-types';

/** A photo ready to upload. Kept in memory only, so no file is left behind while it uploads. */
export interface ReceiptImage {
  bytes: Uint8Array;
  name: string;
  type: 'image/jpeg';
}

/** JPEG quality; the second one is only tried when the first is over the size limit. */
const QUALITIES = [0.7, 0.4] as const;

/**
 * Makes the photo smaller, turns it into a JPEG (which also drops its location and other metadata)
 * and reads it into memory. The resized copy is deleted again whatever happens; the original is
 * the caller's to delete.
 */
export async function prepareReceiptImage(uri: string): Promise<ReceiptImage> {
  const context = ImageManipulator.manipulate(uri, {
    maxWidth: RECEIPT_SCAN_MAX_EDGE_PX,
    maxHeight: RECEIPT_SCAN_MAX_EDGE_PX,
  });
  try {
    const rendered = await context.renderAsync();
    try {
      for (const compress of QUALITIES) {
        const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress });
        try {
          const bytes = await new File(saved.uri).bytes();
          if (bytes.byteLength <= RECEIPT_SCAN_MAX_BYTES) return { bytes, name: 'receipt.jpg', type: 'image/jpeg' };
        } finally {
          deleteFiles([saved.uri]);
        }
      }
    } finally {
      rendered.release();
    }
  } finally {
    context.release();
  }
  throw new ApiError('image_too_large', null, 'The photo is too large.');
}
