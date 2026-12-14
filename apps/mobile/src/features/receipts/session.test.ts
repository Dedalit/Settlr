import { ReceiptTextError } from '../../../modules/receipt-text';
import type { CaptureResult } from './capture';
import type { ParsedReceipt } from './parse/parse-receipt';
import type { ReceiptPrefill } from './prefill';
import { type ScanSessionDeps, type ScanState, createScanSession } from './session';

const RECEIPT: ParsedReceipt = {
  description: 'Trattoria Roma',
  total: 4250,
  currency: 'EUR',
  date: null,
  category: 'food',
  warnings: [],
};

const photos = (...names: string[]): CaptureResult => ({ kind: 'photos', files: names.map((name) => `file:///${name}`) });

function setup({ available = true, open = false } = {}) {
  /** Files the scanner or picker has written that haven't been deleted. */
  const files = new Set<string>();
  const onCapture: jest.Mock<Promise<CaptureResult>, [string]> = jest.fn(async (_source: string) => photos('a'));
  const deps = {
    isAvailable: jest.fn(() => available),
    capture: jest.fn(async (source: string) => {
      const result = await onCapture(source);
      if (result.kind === 'photos') result.files.forEach((file) => files.add(file));
      return result;
    }),
    read: jest.fn<ReturnType<ScanSessionDeps['read']>, Parameters<ScanSessionDeps['read']>>(async () => RECEIPT),
    deleteFiles: jest.fn((uris: readonly string[]) => uris.forEach((uri) => files.delete(uri))),
  };
  const session = createScanSession(deps, { open });
  const read: ReceiptPrefill[] = [];
  session.onRead((prefill) => read.push(prefill));
  const steps: ScanState['step'][] = [];
  session.subscribe(() => steps.push(session.getState().step));
  return { session, deps, files, onCapture, read, steps };
}

/** A promise settled by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** Runs everything that is waiting, the time that "Reading" is shown included. */
async function settle(promise?: Promise<unknown>): Promise<void> {
  await jest.advanceTimersByTimeAsync(2000);
  await promise;
}

describe('starting', () => {
  it('asks for the camera or a photo right away', () => {
    const { session } = setup();
    expect(session.getState()).toEqual({ step: 'off' });
    session.open();
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
    expect(setup({ open: true }).session.getState()).toEqual({ step: 'choose', notice: null });
  });

  it("says so before taking a photo when this device can't read receipts", async () => {
    const { session, deps } = setup({ available: false, open: true });
    expect(session.getState()).toMatchObject({ step: 'failed', failure: { title: "Scanning isn't available", retry: null } });
    await session.capture('camera');
    expect(deps.capture).not.toHaveBeenCalled();
  });
});

describe('reading', () => {
  it('goes from the photo to the prefill and deletes the file', async () => {
    const { session, deps, files, read, steps } = setup();
    session.open();
    await settle(session.capture('camera'));

    expect(deps.read).toHaveBeenCalledWith(['file:///a'], expect.any(AbortSignal));
    expect(read).toEqual([{ description: 'Trattoria Roma', total: 4250, category: 'food', notes: [] }]);
    expect(steps).toEqual(['choose', 'reading', 'off']);
    expect(files.size).toBe(0);
  });

  it('reads all pages, and deletes them all', async () => {
    const { session, deps, files, onCapture } = setup();
    onCapture.mockResolvedValueOnce(photos('a', 'b', 'c'));
    session.open();
    await settle(session.capture('camera'));
    expect(deps.read).toHaveBeenCalledWith(['file:///a', 'file:///b', 'file:///c'], expect.any(AbortSignal));
    expect(files.size).toBe(0);
  });

  it('deletes the files as soon as they are read, but shows "Reading" long enough not to flash', async () => {
    const { session, files } = setup();
    session.open();
    const capturing = session.capture('library');
    await jest.advanceTimersByTimeAsync(300);
    expect(files.size).toBe(0);
    expect(session.getState()).toEqual({ step: 'reading' });
    await settle(capturing);
    expect(session.getState()).toEqual({ step: 'off' });
  });

  it.each<[string, () => Promise<ParsedReceipt | null>, string]>([
    ['no receipt on it', async () => null, "Couldn't read the receipt"],
    [
      'nothing on it that fits in the form',
      async () => ({ ...RECEIPT, description: null, total: null, category: null }),
      "Couldn't read the receipt",
    ],
    ['a photo that cannot be opened', () => Promise.reject(new ReceiptTextError('unreadable-image')), "Couldn't use that photo"],
    ['a reader that fails', () => Promise.reject(new ReceiptTextError('failed')), "Couldn't read the receipt"],
    ['anything else that goes wrong', () => Promise.reject(new Error('?')), "Couldn't read the receipt"],
  ])('%s is a failure, the files are gone and another photo can be chosen', async (_, outcome, title) => {
    const { session, deps, files, read } = setup();
    deps.read.mockImplementationOnce(outcome);
    session.open();
    await settle(session.capture('library'));
    expect(session.getState()).toMatchObject({ step: 'failed', failure: { title } });
    expect(files.size).toBe(0);
    expect(read).toEqual([]);

    session.retry();
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
    await settle(session.capture('library'));
    expect(read).toHaveLength(1);
  });
});

describe('cancelling', () => {
  it('closing the scanner or the picker is silent', async () => {
    const { session, onCapture } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'cancelled' });
    session.open();
    await settle(session.capture('camera'));
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
  });

  it('while reading stops it, and what still arrives is ignored', async () => {
    const { session, deps, files, read } = setup();
    const answer = deferred<ParsedReceipt | null>();
    deps.read.mockReturnValueOnce(answer.promise);
    session.open();
    const capturing = session.capture('library');
    await jest.advanceTimersByTimeAsync(1000);
    const signal = deps.read.mock.calls[0]![1];
    expect(signal.aborted).toBe(false);

    session.cancel();
    expect(signal.aborted).toBe(true);
    expect(session.getState()).toEqual({ step: 'choose', notice: null });

    answer.resolve(RECEIPT);
    await settle(capturing);
    expect(read).toEqual([]);
    expect(files.size).toBe(0);
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
  });

  it('closing the sheet while reading drops the answer and deletes the file', async () => {
    const { session, deps, files, read } = setup();
    const answer = deferred<ParsedReceipt | null>();
    deps.read.mockReturnValueOnce(answer.promise);
    session.open();
    const capturing = session.capture('library');
    await jest.advanceTimersByTimeAsync(1000);
    session.close();
    answer.reject(new Error('Stopped'));
    await settle(capturing);
    expect(read).toEqual([]);
    expect(files.size).toBe(0);
    expect(session.getState()).toEqual({ step: 'off' });
  });

  it('closing the sheet while the picker is open deletes the photo chosen afterwards', async () => {
    const { session, deps, files, onCapture } = setup();
    const picked = deferred<CaptureResult>();
    onCapture.mockReturnValueOnce(picked.promise);
    session.open();
    const capturing = session.capture('library');
    await jest.advanceTimersByTimeAsync(0);
    session.close();
    picked.resolve(photos('late'));
    await settle(capturing);
    expect(deps.deleteFiles).toHaveBeenCalledWith(['file:///late']);
    expect(files.size).toBe(0);
    expect(deps.read).not.toHaveBeenCalled();
    expect(session.getState()).toEqual({ step: 'off' });
  });
});

describe('the camera', () => {
  it('without a scanner goes straight to the photos', async () => {
    const { session, onCapture, read } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'no-scanner' });
    session.open();
    await settle(session.capture('camera'));
    expect(onCapture.mock.calls).toEqual([['camera'], ['library']]);
    expect(read).toHaveLength(1);
  });

  it('explains why when the photos are then closed', async () => {
    const { session, onCapture } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'no-scanner' }).mockResolvedValueOnce({ kind: 'cancelled' });
    session.open();
    await settle(session.capture('camera'));
    expect(session.getState()).toEqual({ step: 'choose', notice: 'no-scanner' });
  });

  it('denied, or photos that cannot be opened, is explained', async () => {
    const { session, onCapture } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'camera-denied' }).mockResolvedValueOnce({ kind: 'failed' });
    session.open();
    await settle(session.capture('camera'));
    expect(session.getState()).toEqual({ step: 'choose', notice: 'camera-denied' });
    await settle(session.capture('library'));
    expect(session.getState()).toEqual({ step: 'choose', notice: 'no-photos' });
  });

  it('opens once when the button is tapped twice', async () => {
    const { session, onCapture } = setup();
    const picked = deferred<CaptureResult>();
    onCapture.mockReturnValueOnce(picked.promise);
    session.open();
    const first = session.capture('camera');
    await session.capture('camera');
    expect(onCapture).toHaveBeenCalledTimes(1);
    picked.resolve({ kind: 'cancelled' });
    await settle(first);
  });
});
