import { requireOptionalNativeModule } from 'expo';

/** One piece of text on one line: a whole printed row, or one column of it. */
export interface TextLine {
  text: string;
  /** 0 to 1. */
  confidence: number;
  /**
   * x and y of the top-left, top-right, bottom-right and bottom-left corner, as parts of the page
   * (0 to 1) from its top-left corner. Text isn't always straight, so this isn't always a rectangle.
   */
  corners: readonly number[];
}

export interface TextPage {
  /** Size in pixels of what was read, upright. */
  width: number;
  height: number;
  lines: readonly TextLine[];
}

/** A part of the photo (0 to 1), from its top-left corner. */
export interface TextArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ReceiptTextErrorCode =
  /** This build or platform has no reader (Android, an older build, tests). */
  | 'not-available'
  /** The file isn't a photo, or it's gone. */
  | 'unreadable-image'
  | 'failed';

export class ReceiptTextError extends Error {
  readonly code: ReceiptTextErrorCode;

  constructor(code: ReceiptTextErrorCode, options?: ErrorOptions) {
    super(`Reading text: ${code}`, options);
    this.name = 'ReceiptTextError';
    this.code = code;
  }
}

interface NativeReceiptText {
  recognizeText: (uri: string, area: readonly number[] | null) => Promise<TextPage>;
}

// Null instead of an error where the native code is missing, so importing this is always safe.
const native = requireOptionalNativeModule<NativeReceiptText>('ReceiptText');

export function isReceiptTextAvailable(): boolean {
  return native !== null;
}

/**
 * The text on a photo, read on the device by Apple's Vision. Nothing leaves the device. Rejects
 * with a ReceiptTextError.
 */
export async function recognizeText(uri: string, area: TextArea | null = null): Promise<TextPage> {
  if (native === null) throw new ReceiptTextError('not-available');
  try {
    return await native.recognizeText(uri, area && [area.x, area.y, area.width, area.height]);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    throw new ReceiptTextError(code === 'ERR_UNREADABLE_IMAGE' ? 'unreadable-image' : 'failed', { cause: error });
  }
}
