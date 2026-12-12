import type { CaptureResult, CaptureSource } from './capture';
import { PHOTO_FAILURE, type ScanFailure, scanFailure } from './failures';
import type { ReceiptImage } from './image';
import { type ReceiptPrefill, localDay, toPrefill } from './prefill';
import type { ReceiptScanResponse } from './scan-types';

/** Why the person is asked to choose again, shown above the buttons. */
export type CaptureNotice = 'camera-denied' | 'no-scanner' | 'no-photos';

export type ScanState =
  /** Not scanning. */
  | { step: 'off' }
  /** Checking whether the person already agreed. */
  | { step: 'opening' }
  | { step: 'consent' }
  /** Camera or photo library? */
  | { step: 'choose'; notice: CaptureNotice | null }
  | { step: 'reading'; pages: number }
  | { step: 'failed'; failure: ScanFailure };

export interface ScanSessionDeps {
  hasConsent: () => Promise<boolean>;
  giveConsent: () => Promise<void>;
  capture: (source: CaptureSource) => Promise<CaptureResult>;
  /** Makes the photo smaller and reads it into memory; cleans up its own files. */
  prepare: (uri: string) => Promise<ReceiptImage>;
  upload: (image: ReceiptImage, signal: AbortSignal) => Promise<ReceiptScanResponse>;
  deleteFiles: (uris: readonly string[]) => void;
}

export interface ScanSession {
  getState: () => ScanState;
  subscribe: (listener: () => void) => () => void;
  /** Called with what was read from the receipt; the session is `off` again by then. */
  onRead: (listener: (prefill: ReceiptPrefill) => void) => () => void;
  /** Starts scanning: the consent first, unless it was given before. */
  open: () => Promise<void>;
  /** "Agree and continue". */
  agree: () => Promise<void>;
  /** Only call it from a tap: the scanner and the photo picker don't open over a moving screen. */
  capture: (source: CaptureSource) => Promise<void>;
  /** "Try again": the same photo, or back to choosing one. */
  retry: () => Promise<void>;
  /** Stops reading and goes back to choosing a photo. */
  cancel: () => void;
  /** Stops everything. */
  close: () => void;
}

/** Ignores a second tap on the scan buttons while the first one is opening the camera or photos. */
const DOUBLE_TAP_MS = 1000;

/**
 * One scan from consent to prefill. Files: the scanner's pages or the picker's copy are deleted as
 * soon as the photo is in memory, or as soon as it turns out that it isn't needed anymore. From
 * then on the photo exists only here, until it has been read or the person gives up.
 */
export function createScanSession(deps: ScanSessionDeps, options: { opening?: boolean } = {}): ScanSession {
  let state: ScanState = options.opening ? { step: 'opening' } : { step: 'off' };
  const listeners = new Set<() => void>();
  const readListeners = new Set<(prefill: ReceiptPrefill) => void>();

  // Every start, cancel and close begins a new run. Whatever an older run still comes back with is
  // dropped (its files are deleted), so a late answer can't change the screen.
  let run = 0;
  let upload: AbortController | null = null;
  let photo: { image: ReceiptImage; pages: number } | null = null;
  let capturedAt = Number.NEGATIVE_INFINITY;

  function set(next: ScanState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function startRun(): number {
    upload?.abort();
    upload = null;
    return ++run;
  }

  function reset(next: ScanState): void {
    startRun();
    photo = null;
    set(next);
  }

  async function open(): Promise<void> {
    const id = startRun();
    photo = null;
    set({ step: 'opening' });
    const agreed = await deps.hasConsent().catch(() => false);
    if (id === run) set(agreed ? { step: 'choose', notice: null } : { step: 'consent' });
  }

  async function agree(): Promise<void> {
    if (state.step !== 'consent') return;
    const id = startRun();
    await deps.giveConsent();
    if (id === run) set({ step: 'choose', notice: null });
  }

  async function capture(source: CaptureSource): Promise<void> {
    if (state.step !== 'choose') return;
    const now = Date.now();
    if (now - capturedAt < DOUBLE_TAP_MS) return;
    capturedAt = now;
    await captureFrom(source, startRun());
  }

  async function captureFrom(source: CaptureSource, id: number): Promise<void> {
    const result = await deps.capture(source).catch((): CaptureResult => ({ kind: 'failed' }));
    if (id !== run) {
      if (result.kind === 'photo') deps.deleteFiles(result.files);
      return;
    }
    switch (result.kind) {
      case 'photo':
        return read(result.uri, result.files, id);
      case 'cancelled':
        return;
      case 'camera-denied':
        return set({ step: 'choose', notice: 'camera-denied' });
      case 'no-scanner':
        // Straight on to the photos; the notice explains why, behind the picker.
        set({ step: 'choose', notice: 'no-scanner' });
        return captureFrom('library', id);
      case 'failed':
        return set({ step: 'choose', notice: source === 'library' ? 'no-photos' : 'no-scanner' });
    }
  }

  async function read(uri: string, files: readonly string[], id: number): Promise<void> {
    const pages = files.length;
    set({ step: 'reading', pages });
    let image: ReceiptImage;
    try {
      image = await deps.prepare(uri);
    } catch (error) {
      if (id === run) set({ step: 'failed', failure: photoFailure(error) });
      return;
    } finally {
      deps.deleteFiles(files);
    }
    if (id !== run) return;
    photo = { image, pages };
    await send(id);
  }

  async function send(id: number): Promise<void> {
    if (photo === null) return;
    const { image, pages } = photo;
    set({ step: 'reading', pages });
    // The last line of defence: no photo leaves the device without consent.
    const agreed = await deps.hasConsent().catch(() => false);
    if (id !== run) return;
    if (!agreed) return reset({ step: 'consent' });

    const controller = new AbortController();
    upload = controller;
    try {
      const response = await deps.upload(image, controller.signal);
      if (id !== run) return;
      const prefill = toPrefill(response, pages, localDay());
      if (prefill === null) throw new Error('Unexpected answer');
      reset({ step: 'off' });
      for (const listener of readListeners) listener(prefill);
    } catch (error) {
      if (id !== run) return;
      const failure = scanFailure(error);
      if (failure.retry !== 'same-photo') photo = null;
      upload = null;
      set({ step: 'failed', failure });
    }
  }

  async function retry(): Promise<void> {
    if (state.step !== 'failed') return;
    if (photo === null) return reset({ step: 'choose', notice: null });
    await send(startRun());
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
    open,
    agree,
    capture,
    retry,
    cancel: () => {
      if (state.step === 'reading') reset({ step: 'choose', notice: null });
    },
    close: () => reset({ step: 'off' }),
  };
}

/** A photo that can't be opened or made smaller isn't worth a second try with the same file. */
function photoFailure(error: unknown): ScanFailure {
  const failure = scanFailure(error);
  return failure.retry === 'new-photo' ? failure : PHOTO_FAILURE;
}
