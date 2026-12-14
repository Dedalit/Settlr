import type { TextArea, TextPage } from '../../../../modules/receipt-text';

/** Room around the text, as a part of the photo: the first look can miss the edges of a line. */
const MARGIN = 0.02;
/** Reading again only helps when it makes the text clearly larger. */
const WORTH_IT = 0.8;

/**
 * The part of the photo that has text on it, or null when that is nearly all of it. The reader
 * makes large photos smaller first, so a receipt that fills a quarter of the picture is read badly;
 * reading only this part again makes its letters as large as they can be.
 */
export function textArea(page: TextPage): TextArea | null {
  const points = page.lines.flatMap(({ corners }) =>
    corners.flatMap((x, i) => (i % 2 === 0 && corners[i + 1] !== undefined ? [{ x, y: corners[i + 1]! }] : [])),
  );
  if (points.length === 0) return null;
  const edge = (values: number[], side: 1 | -1) =>
    Math.min(1, Math.max(0, (side === 1 ? Math.max(...values) : Math.min(...values)) + side * MARGIN));
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, top] = [edge(xs, -1), edge(ys, -1)];
  const [width, height] = [edge(xs, 1) - left, edge(ys, 1) - top];
  return Math.max(width, height) > WORTH_IT ? null : { x: left, y: top, width, height };
}
