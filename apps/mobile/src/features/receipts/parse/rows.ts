import type { TextPage } from '../../../../modules/receipt-text';
import { withoutStrayEnd } from './text';

/** Text the reader returned as one piece: a whole printed line, or one column of it. */
export interface Piece {
  text: string;
  /** 0 to 1. */
  confidence: number;
  /** From the left edge of the text, in pixels of the (straightened) photo. */
  left: number;
  right: number;
  height: number;
}

/** One printed row, left to right. */
export interface Row {
  pieces: Piece[];
  text: string;
  /** The tallest text on the row, in pixels. */
  height: number;
  /** False when a piece could just as well belong to the row above or below. */
  certain: boolean;
}

interface Placed extends Piece {
  /** Middle of the left and right edge. */
  leftY: number;
  rightY: number;
  /** How far the text goes down per pixel to the right; null when its box says nothing about that. */
  slope: number | null;
}

/**
 * Pieces whose middles are further apart than this part of their height aren't on the same row.
 * With more space between the rows there's more room for curled paper, up to the second number.
 */
const MAX_OFFSET = [0.62, 0.75] as const;
/** Within this part of the height there's no doubt. */
const SURE_OFFSET = 0.35;
/** Fewer gaps than this say nothing about the direction: each of them was only a best guess. */
const ENOUGH_GAPS = 4;

/**
 * Puts the pieces of a page back into printed rows: a label and its price are usually two pieces,
 * far apart. Photos are rarely straight and paper curls, so a row is followed along the direction
 * of the text around it instead of straight across the photo.
 *
 * `bend`: how many rows lower (or higher, below 0) the right edge is than that direction says.
 */
export function pageRows(page: TextPage, bend = 0): Row[] {
  const pieces = straighten(page);
  if (pieces.length === 0) return [];
  const width = Math.max(...pieces.map(({ right }) => right)) - Math.min(...pieces.map(({ left }) => left));
  const extra = (bend * rowDistance(pieces) * median(pieces.map(({ height }) => height))) / width;
  const slopeAt = slopeFinder(pieces, []);
  // The prices found in a first round show the direction across the gap better than the text does.
  const first = link(pieces, (y) => slopeAt(y) + extra);
  const { rows } = link(pieces, slopeFinder(pieces, first.gaps));
  return rows;
}

/** Turns the page so that most text runs left to right, whatever way the photo was taken. */
function straighten(page: TextPage): Placed[] {
  const boxes = page.lines.flatMap(({ text, confidence, corners }) => {
    const [tlx, tly, trx, tr_y, brx, bry, blx, bly] = corners;
    if (
      !text.trim() || tlx === undefined || tly === undefined || trx === undefined || tr_y === undefined ||
      brx === undefined || bry === undefined || blx === undefined || bly === undefined
    ) {
      return [];
    }
    const { width: w, height: h } = page;
    return [
      {
        text: withoutStrayEnd(text.trim()),
        confidence,
        tl: { x: tlx * w, y: tly * h },
        tr: { x: trx * w, y: tr_y * h },
        br: { x: brx * w, y: bry * h },
        bl: { x: blx * w, y: bly * h },
      },
    ];
  });
  let dx = 0;
  let dy = 0;
  for (const { tl, tr, br, bl } of boxes) {
    dx += tr.x - tl.x + br.x - bl.x;
    dy += tr.y - tl.y + br.y - bl.y;
  }
  const length = Math.hypot(dx, dy) || 1;
  const cos = length === 1 ? 1 : dx / length;
  const sin = length === 1 ? 0 : dy / length;
  const turn = ({ x, y }: { x: number; y: number }) => ({ x: x * cos + y * sin, y: y * cos - x * sin });

  return boxes.map(({ text, confidence, ...box }) => {
    const [tl, tr, br, bl] = [turn(box.tl), turn(box.tr), turn(box.br), turn(box.bl)];
    const left = (tl.x + bl.x) / 2;
    const right = Math.max(left + 1, (tr.x + br.x) / 2);
    const leftY = (tl.y + bl.y) / 2;
    const rightY = (tr.y + br.y) / 2;
    const height = Math.max(1, (Math.hypot(tl.x - bl.x, tl.y - bl.y) + Math.hypot(tr.x - br.x, tr.y - br.y)) / 2);
    // Short text, and some longer text too, gets a box that is straight in the photo.
    const straightInPhoto = Math.abs(box.tl.y - box.tr.y) < 0.5 || Math.abs(box.tl.x - box.tr.x) < 0.5;
    const tells = right - left > 3 * height && !straightInPhoto;
    return { text, confidence, left, right, leftY, rightY, height, slope: tells ? (rightY - leftY) / (right - left) : null };
  });
}

interface Direction {
  y: number;
  slope: number;
  weight: number;
}

/** The direction of the text at a height of the page: the middle one of what is around it. */
function slopeFinder(pieces: readonly Placed[], gaps: readonly Direction[]): (y: number) => number {
  const height = median(pieces.map((piece) => piece.height));
  const known: Direction[] = [
    ...pieces.flatMap((piece) =>
      piece.slope === null
        ? []
        : [{ y: (piece.leftY + piece.rightY) / 2, slope: piece.slope, weight: piece.right - piece.left }],
    ),
    ...(gaps.length >= ENOUGH_GAPS ? gaps : []),
  ];
  return (y) => {
    const near = known
      .map((direction) => ({
        ...direction,
        weight: direction.weight * Math.exp(-(((direction.y - y) / (6 * height)) ** 2)) + direction.weight * 1e-6,
      }))
      .sort((a, b) => a.slope - b.slope);
    const half = near.reduce((sum, { weight }) => sum + weight, 0) / 2;
    let passed = 0;
    for (const { slope, weight } of near) {
      passed += weight;
      if (passed >= half) return slope;
    }
    return 0;
  };
}

/** Joins every piece with the one that continues it to the right, best matches first. */
function link(pieces: readonly Placed[], slopeAt: (y: number) => number): { rows: Row[]; gaps: Direction[] } {
  const maxOffset = Math.min(MAX_OFFSET[1], Math.max(MAX_OFFSET[0], 0.45 * rowDistance(pieces)));
  interface Pair {
    from: number;
    to: number;
    offset: number;
    gap: number;
  }
  const pairs: Pair[] = [];
  pieces.forEach((a, from) => {
    const slope = slopeAt(a.rightY);
    pieces.forEach((b, to) => {
      const smaller = Math.min(a.height, b.height);
      const gap = b.left - a.right;
      if (from === to || gap < -smaller) return;
      const offset = Math.abs(a.rightY + slope * gap - b.leftY) / smaller;
      if (offset <= 2) pairs.push({ from, to, offset, gap: Math.max(0, gap) / smaller });
    });
  });
  pairs.sort((a, b) => a.offset + a.gap * 0.004 - (b.offset + b.gap * 0.004));

  const rowOf = pieces.map((_, index) => index);
  const members = new Map(pieces.map((_, index) => [index, [index]]));
  const doubtful = new Set<number>();
  const links: Pair[] = [];
  for (const pair of pairs) {
    if (pair.offset > maxOffset) continue;
    const [a, b] = [rowOf[pair.from]!, rowOf[pair.to]!];
    if (a === b) continue;
    const [left, right] = [members.get(a)!, members.get(b)!];
    if (overlap(left.map((i) => pieces[i]!), right.map((i) => pieces[i]!))) {
      // Two pieces want the same place. It's only certain when the other one was clearly further off.
      const chosen = links.find((other) => other.to === pair.to || other.from === pair.from);
      if (chosen && pair.offset - chosen.offset < SURE_OFFSET) doubtful.add(chosen.from).add(chosen.to);
      continue;
    }
    for (const index of right) rowOf[index] = a;
    members.set(a, [...left, ...right]);
    members.delete(b);
    links.push(pair);
  }

  const gaps = links.flatMap(({ from, to, gap }): Direction[] => {
    if (gap < 4) return [];
    const [a, b] = [pieces[from]!, pieces[to]!];
    const width = b.left - a.right;
    return [{ y: (a.rightY + b.leftY) / 2, slope: (b.leftY - a.rightY) / width, weight: width }];
  });

  const rows = [...members.values()].map((indexes) => {
    const sorted = indexes.map((index) => pieces[index]!).sort((a, b) => a.left - b.left);
    const first = sorted[0]!;
    // Rows are ordered by where they cross one vertical line, however tilted they are.
    const slope = slopeAt(first.leftY);
    return {
      y: first.leftY - slope * first.left,
      row: {
        pieces: sorted.map(({ text, confidence, left, right, height }) => ({ text, confidence, left, right, height })),
        text: sorted.map((piece) => piece.text).join('  '),
        height: Math.max(...sorted.map((piece) => piece.height)),
        certain: !indexes.some((index) => doubtful.has(index)),
      },
    };
  });
  return { rows: rows.sort((a, b) => a.y - b.y).map(({ row }) => row), gaps };
}

/** From one row to the next, in text heights. */
function rowDistance(pieces: readonly Placed[]): number {
  return median(
    pieces.flatMap((piece) => {
      const below = pieces
        .filter((other) => other.left < piece.right && piece.left < other.right && other.leftY > piece.leftY + piece.height * 0.5)
        .map((other) => (other.leftY - piece.leftY) / piece.height);
      return below.length > 0 ? [Math.min(...below)] : [];
    }),
  );
}

function overlap(a: readonly Placed[], b: readonly Placed[]): boolean {
  return a.some((one) =>
    b.some((other) => {
      const shared = Math.min(one.right, other.right) - Math.max(one.left, other.left);
      return shared > Math.min(one.height, other.height);
    }),
  );
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
}
