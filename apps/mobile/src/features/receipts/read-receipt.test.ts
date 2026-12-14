import { TODAY, photoOf } from './parse/test-receipt';
import { readReceipt } from './read-receipt';

const PAGE = photoOf(['BAR CENTRALE', 'P.IVA 10987654321', ['CAFFE', '1,20'], ['TOTALE', '1,20']]);
const SMALL = { ...PAGE, lines: PAGE.lines.map((line) => ({ ...line, corners: line.corners.map((value) => 0.4 + value * 0.2) })) };

it('reads the whole photo once when the text fills it', async () => {
  const full = { ...PAGE, lines: [...PAGE.lines, { text: '-', confidence: 1, corners: [0, 0, 1, 0, 1, 1, 0, 1] }] };
  const recognize = jest.fn(async () => full);
  await expect(readReceipt(['a'], recognize, TODAY)).resolves.toMatchObject({ description: 'Bar Centrale', total: 120 });
  expect(recognize.mock.calls).toEqual([['a', null]]);
});

it('reads a small receipt again, only the part with text', async () => {
  const recognize = jest.fn(async (_uri: string, area: unknown) => (area === null ? SMALL : PAGE));
  await expect(readReceipt(['a'], recognize, TODAY)).resolves.toMatchObject({ total: 120 });
  expect(recognize).toHaveBeenCalledTimes(2);
  const { x, width } = recognize.mock.calls[1]![1] as { x: number; width: number };
  expect(x).toBeGreaterThan(0.35);
  expect(x + width).toBeLessThan(0.65);
});

it('reads the pages one after another', async () => {
  let busy = 0;
  const recognize = jest.fn(async () => {
    expect(++busy).toBe(1);
    await Promise.resolve();
    busy--;
    return { ...PAGE, lines: [] };
  });
  await expect(readReceipt(['a', 'b', 'c'], recognize, TODAY)).resolves.toBeNull();
  expect(recognize.mock.calls.map(([uri]: unknown[]) => uri)).toEqual(['a', 'b', 'c']);
});

it('stops between pages, and passes errors on', async () => {
  const controller = new AbortController();
  const recognize = jest.fn(async () => {
    controller.abort();
    return { ...PAGE, lines: [] };
  });
  await expect(readReceipt(['a', 'b'], recognize, TODAY, controller.signal)).rejects.toThrow('Stopped');
  expect(recognize).toHaveBeenCalledTimes(1);
  await expect(readReceipt(['a'], () => Promise.reject(new Error('corrupt')), TODAY)).rejects.toThrow('corrupt');
});
