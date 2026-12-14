import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';

import { api } from '@/features/api/api';
import { useAuth } from '@/features/auth/auth-provider';

import { captureReceipt } from './capture';
import {
  giveReceiptConsent,
  loadReceiptConsent,
  receiptConsent,
  subscribeReceiptConsent,
  withdrawReceiptConsent,
} from './consent';
import { deleteFiles } from './files';
import { prepareReceiptImage } from './image';
import type { ReceiptPrefill } from './prefill';
import { type ScanSession, type ScanState, createScanSession } from './session';
import { uploadReceipt } from './upload';

export interface ReceiptScan {
  state: ScanState;
  session: ScanSession;
}

/**
 * Receipt scanning for a form. `onRead` gets what was read. With `openAtStart` the scan starts as
 * soon as the screen appears (only up to the question "camera or photo?").
 */
export function useReceiptScan(
  onRead: (prefill: ReceiptPrefill) => void,
  { openAtStart = false }: { openAtStart?: boolean } = {},
): ReceiptScan {
  const userId = useAuth().session?.user.id ?? null;
  const [session] = useState(() =>
    createScanSession(
      {
        hasConsent: () => loadReceiptConsent(userId),
        giveConsent: async () => {
          if (userId !== null) await giveReceiptConsent(userId);
        },
        capture: captureReceipt,
        prepare: prepareReceiptImage,
        upload: (image, signal) => uploadReceipt(api, image, signal),
        deleteFiles,
      },
      { opening: openAtStart },
    ),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState);

  const read = useEffectEvent(onRead);
  useEffect(() => session.onRead((prefill) => read(prefill)), [session]);

  // Closing the sheet stops the scan (and the upload).
  useEffect(() => {
    // Only a new session is "opening" here: an effect that runs again mustn't start another scan.
    if (session.getState().step === 'opening') void session.open();
    return () => session.close();
  }, [session]);

  return { state, session };
}

/** Whether you agreed to send receipt photos on this device; null while it's being read. */
export function useReceiptConsent(): { agreed: boolean | null; withdraw: () => Promise<void> } {
  const userId = useAuth().session?.user.id ?? null;
  const agreed = useSyncExternalStore(subscribeReceiptConsent, () => receiptConsent(userId));
  useEffect(() => {
    void loadReceiptConsent(userId);
  }, [userId]);
  return {
    agreed,
    withdraw: async () => {
      if (userId !== null) await withdrawReceiptConsent(userId);
    },
  };
}
