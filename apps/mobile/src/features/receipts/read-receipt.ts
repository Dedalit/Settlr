import type { TextArea, TextPage } from '../../../modules/receipt-text';
import { textArea } from './parse/area';
import { type ParsedReceipt, parseReceipt } from './parse/parse-receipt';

/** recognizeText of modules/receipt-text; scripts/receipt-eval and the tests pass their own. */
export type RecognizeText = (uri: string, area: TextArea | null) => Promise<TextPage>;

/**
 * Reads the photos of one receipt, in order. Null when there's no receipt on them; rejects when a
 * photo can't be opened or read, or when it's stopped. `today` is YYYY-MM-DD.
 */
export async function readReceipt(
  uris: readonly string[],
  recognize: RecognizeText,
  today: string,
  signal?: AbortSignal,
): Promise<ParsedReceipt | null> {
  const pages: TextPage[] = [];
  // One at a time: a photo takes a lot of memory while it's read.
  for (const uri of uris) {
    if (signal?.aborted) throw new Error('Stopped');
    const page = await recognize(uri, null);
    const area = textArea(page);
    pages.push(area === null ? page : await recognize(uri, area));
  }
  return parseReceipt(pages, today);
}
