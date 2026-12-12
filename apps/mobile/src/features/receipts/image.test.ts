import { isApiError } from '@/features/api/errors';

import { deleteFiles } from './files';
import { prepareReceiptImage } from './image';
import { receiptForm, uploadReceipt } from './upload';

const MB = 1024 * 1024;

/** Files on the fake disk, by URI. */
const mockDisk = new Map<string, Uint8Array>();
const mockDelete = jest.fn((uri: string) => void mockDisk.delete(uri));
jest.mock('expo-file-system', () => ({
  File: class {
    readonly uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    delete() {
      mockDelete(this.uri);
    }
    async bytes() {
      const bytes = mockDisk.get(this.uri);
      if (!bytes) throw new Error(`No file ${this.uri}`);
      return bytes;
    }
  },
}));

const mockManipulate = jest.fn();
const mockRender = jest.fn();
const mockSave = jest.fn();
const mockRelease = jest.fn();
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: (...args: unknown[]) => {
      mockManipulate(...args);
      return {
        renderAsync: async () => {
          await mockRender();
          return { saveAsync: mockSave, release: mockRelease };
        },
        release: mockRelease,
      };
    },
  },
}));

/** saveAsync writes a file of each of these sizes in turn. */
function savesOf(...sizes: number[]) {
  sizes.forEach((size, i) => {
    mockSave.mockImplementationOnce(async () => {
      const uri = `file:///cache/resized-${i}.jpg`;
      mockDisk.set(uri, new Uint8Array(size));
      return { uri, width: 10, height: 10 };
    });
  });
}

beforeEach(() => {
  mockDisk.clear();
  mockDelete.mockReset().mockImplementation((uri) => void mockDisk.delete(uri));
  mockManipulate.mockReset();
  mockRender.mockReset();
  mockSave.mockReset();
  mockRelease.mockReset();
  mockDisk.set('file:///original.heic', new Uint8Array(8 * MB));
});

describe('prepareReceiptImage', () => {
  it('is a JPEG in memory of at most 1568 px, without leaving a file', async () => {
    savesOf(1000);
    const image = await prepareReceiptImage('file:///original.heic');
    expect(image).toMatchObject({ name: 'receipt.jpg', type: 'image/jpeg' });
    expect(image.bytes.byteLength).toBe(1000);
    expect(mockManipulate).toHaveBeenCalledWith('file:///original.heic', { maxWidth: 1568, maxHeight: 1568 });
    expect(mockSave).toHaveBeenCalledWith({ format: 'jpeg', compress: 0.7 });
    expect([...mockDisk.keys()]).toEqual(['file:///original.heic']);
    expect(mockRelease).toHaveBeenCalledTimes(2);
  });

  it('compresses more when it is over 5 MB', async () => {
    savesOf(5 * MB + 1, 5 * MB);
    const image = await prepareReceiptImage('file:///original.heic');
    expect(image.bytes.byteLength).toBe(5 * MB);
    expect(mockSave.mock.calls.map(([options]) => options.compress)).toEqual([0.7, 0.4]);
    expect([...mockDisk.keys()]).toEqual(['file:///original.heic']);
  });

  it('gives up when it stays over 5 MB', async () => {
    savesOf(6 * MB, 6 * MB);
    const error = await prepareReceiptImage('file:///original.heic').catch((e: unknown) => e);
    expect(isApiError(error) && error.code).toBe('image_too_large');
    expect([...mockDisk.keys()]).toEqual(['file:///original.heic']);
  });

  it('cleans up when the photo cannot be opened, saved or read', async () => {
    mockRender.mockRejectedValueOnce(new Error('corrupt'));
    await expect(prepareReceiptImage('file:///original.heic')).rejects.toThrow('corrupt');

    mockSave.mockRejectedValueOnce(new Error('disk full'));
    await expect(prepareReceiptImage('file:///original.heic')).rejects.toThrow('disk full');

    mockSave.mockResolvedValueOnce({ uri: 'file:///cache/gone.jpg' });
    await expect(prepareReceiptImage('file:///original.heic')).rejects.toThrow('No file');

    expect([...mockDisk.keys()]).toEqual(['file:///original.heic']);
    expect(mockRelease).toHaveBeenCalled();
  });
});

describe('deleteFiles', () => {
  it('deletes each file once, and does not mind missing ones or errors', () => {
    mockDisk.set('file:///a', new Uint8Array(1));
    mockDisk.set('file:///b', new Uint8Array(1));
    mockDelete.mockImplementationOnce(() => {
      throw new Error('busy');
    });
    expect(() => deleteFiles(['file:///a', 'file:///a', 'file:///missing', 'file:///b'])).not.toThrow();
    expect(mockDelete.mock.calls).toEqual([['file:///a'], ['file:///b']]);
  });
});

describe('the upload', () => {
  const image = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), name: 'receipt.jpg', type: 'image/jpeg' } as const;

  it('goes to the scan endpoint with a long timeout and can be cancelled', async () => {
    const post = jest.fn(async () => ({ success: true }));
    const { signal } = new AbortController();
    await uploadReceipt({ post } as never, image, signal);
    expect(post).toHaveBeenCalledWith('/api/receipts/scan', expect.any(FormData), { signal, timeoutMs: 75_000 });
  });

  // Guards against an Expo update that changes which multipart parts its fetch accepts.
  it("is one JPEG called image, in a form Expo's fetch can send, more than once", async () => {
    const { convertFormDataAsync } = jest.requireActual('expo/src/winter/fetch/convertFormData');
    const { installFormDataPatch } = jest.requireActual('expo/src/winter/FormData');
    const { default: NativeFormData } = jest.requireActual('react-native/Libraries/Network/FormData');
    // The FormData the app has; in Jest the global one is Node's.
    const original = globalThis.FormData;
    globalThis.FormData = installFormDataPatch(NativeFormData) as never;
    try {
      const form = receiptForm(image);
      const bodies: string[] = [];
      for (let i = 0; i < 2; i++) {
        const { body } = (await convertFormDataAsync(form, 'BOUNDARY')) as { body: Uint8Array };
        bodies.push(Array.from(body, (byte) => String.fromCharCode(byte)).join(''));
      }
      expect(bodies[0]).toBe(
        '--BOUNDARY\r\ncontent-disposition: form-data; name="image"; filename="receipt.jpg"\r\n' +
          'content-type: image/jpeg\r\n\r\n\xff\xd8\xff\x01\x02\x03\r\n--BOUNDARY--\r\n',
      );
      expect(bodies[1]).toBe(bodies[0]);
    } finally {
      globalThis.FormData = original;
    }
  });
});
