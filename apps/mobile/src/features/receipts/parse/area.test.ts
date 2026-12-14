import { textArea } from './area';

const line = (x: number, y: number, width: number, height = 0.02) => ({
  text: 'x',
  confidence: 1,
  corners: [x, y, x + width, y, x + width, y + height, x, y + height],
});
const page = (...lines: ReturnType<typeof line>[]) => ({ width: 100, height: 100, lines });

it('is the part with text and some room around it', () => {
  const area = textArea(page(line(0.4, 0.3, 0.2), line(0.35, 0.6, 0.3)))!;
  expect(area.x).toBeCloseTo(0.33);
  expect(area.y).toBeCloseTo(0.28);
  expect(area.width).toBeCloseTo(0.34);
  expect(area.height).toBeCloseTo(0.36);
});

it('stays inside the photo', () => {
  const area = textArea(page(line(0, 0.005, 0.5)))!;
  expect([area.x, area.y]).toEqual([0, 0]);
});

it("is null when there's no text or it fills the photo", () => {
  expect(textArea(page())).toBeNull();
  expect(textArea(page(line(0.3, 0.05, 0.3), line(0.3, 0.92, 0.3)))).toBeNull();
});
