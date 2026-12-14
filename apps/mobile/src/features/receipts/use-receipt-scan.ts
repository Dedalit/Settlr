import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';

import { isReceiptTextAvailable, recognizeText } from '../../../modules/receipt-text';
import { captureReceipt } from './capture';
import { deleteFiles } from './files';
import { type ReceiptPrefill, localDay } from './prefill';
import { readReceipt } from './read-receipt';
import { type ScanSession, type ScanState, createScanSession } from './session';

export interface ReceiptScan {
  state: ScanState;
  session: ScanSession;
}

/**
 * Receipt scanning for a form. `onRead` gets what was read. With `openAtStart` the question "camera
 * or photo?" is on screen from the start.
 */
export function useReceiptScan(
  onRead: (prefill: ReceiptPrefill) => void,
  { openAtStart = false }: { openAtStart?: boolean } = {},
): ReceiptScan {
  const [session] = useState(() =>
    createScanSession(
      {
        isAvailable: isReceiptTextAvailable,
        capture: captureReceipt,
        read: (uris, signal) => readReceipt(uris, recognizeText, localDay(), signal),
        deleteFiles,
      },
      { open: openAtStart },
    ),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState);

  const read = useEffectEvent(onRead);
  useEffect(() => session.onRead((prefill) => read(prefill)), [session]);

  // Closing the sheet stops the scan.
  useEffect(() => () => session.close(), [session]);

  return { state, session };
}
