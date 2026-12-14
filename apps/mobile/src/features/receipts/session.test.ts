import { ApiError } from '@/features/api/errors';

import type { CaptureResult } from './capture';
import type { ReceiptPrefill } from './prefill';
import { type ScanSessionDeps, type ScanState, createScanSession } from './session';

const RESPONSE = {
  success: true as const,
  receipt: { description: 'Trattoria Roma', total: 42.5, currency: 'EUR', date: null, category: 'food' as const },
  warnings: [],
};
const IMAGE = { bytes: new Uint8Array([1]), name: 'receipt.jpg', type: 'image/jpeg' as const };

const photo = (...names: string[]): CaptureResult => ({
  kind: 'photo',
  uri: `file:///${names[0]}`,
  files: names.map((name) => `file:///${name}`),
});

function setup({ agreed = true } = {}) {
  const consent = { agreed };
  /** Files the scanner or picker has written that haven't been deleted. */
  const files = new Set<string>();
  const onCapture: jest.Mock<Promise<CaptureResult>, [string]> = jest.fn(async (_source: string) => photo('a'));

  const deps = {
    hasConsent: jest.fn(async () => consent.agreed),
    giveConsent: jest.fn(async () => {
      consent.agreed = true;
    }),
    capture: jest.fn(async (source: string) => {
      const result = await onCapture(source);
      if (result.kind === 'photo') result.files.forEach((file) => files.add(file));
      return result;
    }),
    prepare: jest.fn(async () => IMAGE),
    upload: jest.fn<ReturnType<ScanSessionDeps['upload']>, Parameters<ScanSessionDeps['upload']>>(async () => RESPONSE),
    deleteFiles: jest.fn((uris: readonly string[]) => uris.forEach((uri) => files.delete(uri))),
  };
  const session = createScanSession(deps);
  const read: ReceiptPrefill[] = [];
  session.onRead((prefill) => read.push(prefill));
  const steps: ScanState['step'][] = [];
  session.subscribe(() => steps.push(session.getState().step));
  return { session, deps, consent, files, onCapture, read, steps };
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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const error = (code: string) => new ApiError(code, 400, code);

describe('consent', () => {
  it('comes first and nothing is taken or sent before it', async () => {
    const { session, deps } = setup({ agreed: false });
    await session.open();
    expect(session.getState()).toEqual({ step: 'consent' });
    await session.capture('camera');
    await session.retry();
    expect(deps.capture).not.toHaveBeenCalled();
    expect(deps.upload).not.toHaveBeenCalled();

    await session.agree();
    expect(deps.giveConsent).toHaveBeenCalledTimes(1);
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
  });

  it('"Not now" closes it without agreeing', async () => {
    const { session, deps } = setup({ agreed: false });
    await session.open();
    session.close();
    expect(session.getState()).toEqual({ step: 'off' });
    expect(deps.giveConsent).not.toHaveBeenCalled();
  });

  it("isn't asked again", async () => {
    const { session, deps } = setup();
    await session.open();
    expect(session.getState().step).toBe('choose');
    expect(deps.giveConsent).not.toHaveBeenCalled();
  });

  it('is asked when the storage fails', async () => {
    const { session, deps } = setup();
    deps.hasConsent.mockRejectedValueOnce(new Error('disk'));
    await session.open();
    expect(session.getState().step).toBe('consent');
  });

  it('is checked once more right before the upload', async () => {
    const { session, deps, consent, files } = setup();
    await session.open();
    consent.agreed = false;
    await session.capture('library');
    expect(deps.upload).not.toHaveBeenCalled();
    expect(session.getState()).toEqual({ step: 'consent' });
    expect(files.size).toBe(0);
  });
});

describe('reading', () => {
  it('goes from the photo to the prefill and deletes the files before uploading', async () => {
    const { session, deps, files, read, steps } = setup();
    let filesDuringUpload = -1;
    deps.upload.mockImplementationOnce(async () => {
      filesDuringUpload = files.size;
      return RESPONSE;
    });
    await session.open();
    await session.capture('camera');

    expect(deps.prepare).toHaveBeenCalledWith('file:///a');
    expect(deps.upload).toHaveBeenCalledWith(IMAGE, expect.any(AbortSignal));
    expect(read).toMatchObject([{ description: 'Trattoria Roma', total: 4250, category: 'food' }]);
    expect(steps).toEqual(['opening', 'choose', 'reading', 'reading', 'off']);
    expect(filesDuringUpload).toBe(0);
    expect(files.size).toBe(0);
  });

  it('uses the first of several pages, says so and deletes them all', async () => {
    const { session, deps, files, onCapture, read } = setup();
    onCapture.mockResolvedValueOnce(photo('a', 'b', 'c'));
    await session.open();
    await session.capture('camera');
    expect(deps.prepare).toHaveBeenCalledWith('file:///a');
    expect(read[0]?.notes).toContainEqual({ kind: 'extra-pages', pages: 3 });
    expect(files.size).toBe(0);
  });

  it('a photo that cannot be opened is reported, and deleted', async () => {
    const { session, deps, files } = setup();
    deps.prepare.mockRejectedValueOnce(new Error('corrupt'));
    await session.open();
    await session.capture('library');
    expect(session.getState()).toMatchObject({ step: 'failed', failure: { title: "Couldn't use that photo" } });
    expect(deps.upload).not.toHaveBeenCalled();
    expect(files.size).toBe(0);

    await session.retry();
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
  });

  it('a photo that is too large is reported as that', async () => {
    const { session, deps } = setup();
    deps.prepare.mockRejectedValueOnce(error('image_too_large'));
    await session.open();
    await session.capture('library');
    expect(session.getState()).toMatchObject({ failure: { title: 'That photo is too large' } });
  });

  it('an answer that makes no sense is a failure', async () => {
    const { session, deps, read } = setup();
    deps.upload.mockResolvedValueOnce({ success: true } as never);
    await session.open();
    await session.capture('library');
    expect(session.getState().step).toBe('failed');
    expect(read).toEqual([]);
  });
});

describe('trying again', () => {
  it('sends the same photo after a dropped connection, with no file left', async () => {
    const { session, deps, files, read } = setup();
    deps.upload.mockRejectedValueOnce(error('network'));
    await session.open();
    await session.capture('library');
    expect(session.getState()).toMatchObject({ step: 'failed', failure: { retry: 'same-photo' } });
    expect(files.size).toBe(0);

    await session.retry();
    expect(deps.capture).toHaveBeenCalledTimes(1);
    expect(deps.upload).toHaveBeenCalledTimes(2);
    expect(read).toHaveLength(1);
    expect(session.getState().step).toBe('off');
  });

  it('asks for another photo when this one cannot be read', async () => {
    const { session, deps, files } = setup();
    deps.upload.mockRejectedValueOnce(error('receipt_unreadable'));
    await session.open();
    await session.capture('library');
    await session.retry();
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
    expect(deps.upload).toHaveBeenCalledTimes(1);
    expect(files.size).toBe(0);
  });
});

describe('cancelling', () => {
  it('closing the scanner or the picker is silent', async () => {
    const { session, onCapture } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'cancelled' });
    await session.open();
    await session.capture('camera');
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
  });

  it('while uploading aborts the request', async () => {
    const { session, deps, files, read } = setup();
    const answer = deferred<typeof RESPONSE>();
    deps.upload.mockReturnValueOnce(answer.promise);
    await session.open();
    const capturing = session.capture('library');
    await flush();
    const signal = deps.upload.mock.calls[0]![1];
    expect(signal.aborted).toBe(false);

    session.cancel();
    expect(signal.aborted).toBe(true);
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
    expect(files.size).toBe(0);

    // What arrives after that changes nothing.
    answer.reject(error('aborted'));
    await capturing;
    expect(session.getState()).toEqual({ step: 'choose', notice: null });
    expect(read).toEqual([]);
  });

  it('ignores an answer that still arrives', async () => {
    const { session, deps, read } = setup();
    const answer = deferred<typeof RESPONSE>();
    deps.upload.mockReturnValueOnce(answer.promise);
    await session.open();
    const capturing = session.capture('library');
    await flush();
    session.close();
    answer.resolve(RESPONSE);
    await capturing;
    expect(read).toEqual([]);
    expect(session.getState()).toEqual({ step: 'off' });
  });

  it('while the photo is prepared deletes it and uploads nothing', async () => {
    const { session, deps, files } = setup();
    const prepared = deferred<typeof IMAGE>();
    deps.prepare.mockReturnValueOnce(prepared.promise);
    await session.open();
    const capturing = session.capture('library');
    await flush();
    session.cancel();
    prepared.resolve(IMAGE);
    await capturing;
    expect(deps.upload).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  it('closing the sheet while the picker is open deletes the photo chosen afterwards', async () => {
    const { session, deps, files, onCapture } = setup();
    const picked = deferred<CaptureResult>();
    onCapture.mockReturnValueOnce(picked.promise);
    await session.open();
    const capturing = session.capture('library');
    await flush();
    session.close();
    picked.resolve(photo('late'));
    await capturing;
    expect(deps.deleteFiles).toHaveBeenCalledWith(['file:///late']);
    expect(files.size).toBe(0);
    expect(deps.prepare).not.toHaveBeenCalled();
    expect(session.getState()).toEqual({ step: 'off' });
  });
});

describe('the camera', () => {
  it('without a scanner goes straight to the photos', async () => {
    const { session, onCapture, read } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'no-scanner' });
    await session.open();
    await session.capture('camera');
    expect(onCapture.mock.calls).toEqual([['camera'], ['library']]);
    expect(read).toHaveLength(1);
  });

  it('explains why when the photos are then closed', async () => {
    const { session, onCapture } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'no-scanner' }).mockResolvedValueOnce({ kind: 'cancelled' });
    await session.open();
    await session.capture('camera');
    expect(session.getState()).toEqual({ step: 'choose', notice: 'no-scanner' });
  });

  it('denied, or photos that cannot be opened, is explained', async () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(10_000);
    const { session, onCapture } = setup();
    onCapture.mockResolvedValueOnce({ kind: 'camera-denied' }).mockResolvedValueOnce({ kind: 'failed' });
    await session.open();
    await session.capture('camera');
    expect(session.getState()).toEqual({ step: 'choose', notice: 'camera-denied' });
    await session.capture('library');
    expect(session.getState()).toEqual({ step: 'choose', notice: 'no-photos' });
    jest.restoreAllMocks();
  });

  it('opens once when the button is tapped twice', async () => {
    const { session, onCapture } = setup();
    const picked = deferred<CaptureResult>();
    onCapture.mockReturnValueOnce(picked.promise);
    await session.open();
    const first = session.capture('camera');
    await session.capture('camera');
    expect(onCapture).toHaveBeenCalledTimes(1);
    picked.resolve({ kind: 'cancelled' });
    await first;
  });
});
