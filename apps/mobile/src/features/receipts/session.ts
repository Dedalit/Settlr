import type { CaptureResult, CaptureSource } from './capture';
import { NOT_AVAILABLE, NOT_A_RECEIPT, type ScanFailure, scanFailure } from './failures';
import type { ParsedReceipt } from './parse/parse-receipt';
import { type ReceiptPrefill, localDay, toPrefill } from './prefill';

/** Why the person is asked to choose again, shown above the buttons. */
export type CaptureNotice = 'camera-denied' | 'no-scanner' | 'no-photos';

export type ScanState =
  /** Not scanning. */
  | { step: 'off' }
  /** Camera or photo library? */
  | { step: 'choose'; notice: CaptureNotice | null }
  | { step: 'reading' }
  | { step: 'failed'; failure: ScanFailure };

export interface ScanSessionDeps {
  /** Whether this device can read receipts at all. */
  isAvailable: () => boolean;
  capture: (source: CaptureSource) => Promise<CaptureResult>;
  /** Reads the pages of one receipt; null when there's no receipt on them. */
  read: (uris: readonly string[], signal: AbortSignal) => Promise<ParsedReceipt | null>;
  deleteFiles: (uris: readonly string[]) => void;
}

export interface ScanSession {
  getState: () => ScanState;
  subscribe: (listener: () => void) => () => void;
  /** Called with what was read from the receipt; the session is `off` again by then. */
  onRead: (listener: (prefill: ReceiptPrefill) => void) => () => void;
  /** Starts scanning: camera or photo? */
  open: () => void;
  /** Only call it from a tap: the scanner and the photo picker don't open over a moving screen. */
  capture: (source: CaptureSource) => Promise<void>;
  /** "Try again": back to choosing a photo. */
  retry: () => void;
  /** Stops reading and goes back to choosing a photo. */
  cancel: () => void;
  /** Stops everything. */
  close: () => void;
}

/** Ignores a second tap on the scan buttons while the first one is opening the camera or photos. */
const DOUBLE_TAP_MS = 1000;
/** Reading often takes less than a second: shown at least this long, so the screen doesn't flash. */
const MIN_READING_MS = 700;

/**
 * One scan from photo to prefill. The photos are files that only exist for the scan: the scanner's
 * pages or the picker's copy are deleted as soon as they have been read, or as soon as it turns out
 * that they aren't needed anymore.
 */
export function createScanSession(deps: ScanSessionDeps, options: { open?: boolean } = {}): ScanSession {
  const start = (): ScanState =>
    deps.isAvailable() ? { step: 'choose', notice: null } : { step: 'failed', failure: NOT_AVAILABLE };
  let state: ScanState = options.open ? start() : { step: 'off' };
  const listeners = new Set<() => void>();
  const readListeners = new Set<(prefill: ReceiptPrefill) => void>();

  // Every start, cancel and close begins a new run. Whatever an older run still comes back with is
  // dropped (its files are deleted), so a late answer can't change the screen.
  let run = new AbortController();
  let capturedAt = Number.NEGATIVE_INFINITY;

  function set(next: ScanState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function startRun(): AbortSignal {
    run.abort();
    run = new AbortController();
    return run.signal;
  }

  function reset(next: ScanState): void {
    startRun();
    set(next);
  }

  async function capture(source: CaptureSource): Promise<void> {
    if (state.step !== 'choose') return;
    const now = Date.now();
    if (now - capturedAt < DOUBLE_TAP_MS) return;
    capturedAt = now;
    await captureFrom(source, startRun());
  }

  async function captureFrom(source: CaptureSource, signal: AbortSignal): Promise<void> {
    const result = await deps.capture(source).catch((): CaptureResult => ({ kind: 'failed' }));
    if (signal.aborted) {
      if (result.kind === 'photos') deps.deleteFiles(result.files);
      return;
    }
    switch (result.kind) {
      case 'photos':
        return read(result.files, signal);
      case 'cancelled':
        return;
      case 'camera-denied':
        return set({ step: 'choose', notice: 'camera-denied' });
      case 'no-scanner':
        // Straight on to the photos; the notice explains why, behind the picker.
        set({ step: 'choose', notice: 'no-scanner' });
        return captureFrom('library', signal);
      case 'failed':
        return set({ step: 'choose', notice: source === 'library' ? 'no-photos' : 'no-scanner' });
    }
  }

  async function read(files: readonly string[], signal: AbortSignal): Promise<void> {
    set({ step: 'reading' });
    const shown = new Promise<void>((resolve) => setTimeout(resolve, MIN_READING_MS));
    let prefill: ReceiptPrefill | null = null;
    let failure = NOT_A_RECEIPT;
    try {
      const receipt = await deps.read(files, signal);
      prefill = receipt && toPrefill(receipt, localDay());
    } catch (error) {
      failure = scanFailure(error);
    } finally {
      deps.deleteFiles(files);
    }
    await shown;
    if (signal.aborted) return;
    if (prefill === null) return set({ step: 'failed', failure });
    reset({ step: 'off' });
    for (const listener of readListeners) listener(prefill);
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onRead: (listener) => {
      readListeners.add(listener);
      return () => readListeners.delete(listener);
    },
    open: () => reset(start()),
    capture,
    retry: () => {
      if (state.step === 'failed') reset(start());
    },
    cancel: () => {
      if (state.step === 'reading') reset(start());
    },
    close: () => reset({ step: 'off' }),
  };
}
