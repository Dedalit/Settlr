import type { TextPage } from '../../../../modules/receipt-text';
import { type ParsedReceipt, parseReceipt } from './parse-receipt';

// For tests: an invented receipt as the reader would return it, one piece of text per column.

/** One column per string; the last one is against the right edge. A single string is on the left. */
export type PrintedRow = string | string[] | { text: string | string[]; size?: number; confidence?: number };

export interface Photo {
  /** Degrees the paper is turned in the photo, clockwise. */
  tilt?: number;
  /** How far the middle of every row sags, in row heights: curled paper. */
  curl?: number;
  /** For every piece that doesn't have its own. */
  confidence?: number;
}

const WIDTH = 600;
const ROW = 30;
const LETTER = 12;

export function photoOf(rows: readonly PrintedRow[], { tilt = 0, curl = 0, confidence = 0.95 }: Photo = {}): TextPage {
  const height = (rows.length + 2) * ROW;
  // Big enough to hold the paper however it's turned.
  const side = Math.ceil(Math.hypot(WIDTH, height)) + 20;
  const angle = (tilt * Math.PI) / 180;
  const corner = (x: number, y: number): number[] => {
    const bent = y + curl * ROW * Math.sin((Math.PI * x) / WIDTH);
    const [dx, dy] = [x - WIDTH / 2, bent - height / 2];
    return [
      (side / 2 + dx * Math.cos(angle) - dy * Math.sin(angle)) / side,
      (side / 2 + dx * Math.sin(angle) + dy * Math.cos(angle)) / side,
    ];
  };

  const lines = rows.flatMap((printed, index) => {
    const row = typeof printed === 'string' || Array.isArray(printed) ? { text: printed } : printed;
    const { size = 1 } = row;
    const columns = typeof row.text === 'string' ? [row.text] : row.text;
    return columns.flatMap((text, column) => {
      if (!text) return [];
      const width = text.length * LETTER * size;
      const right = column === columns.length - 1;
      const left = columns.length === 1 ? 20 : right ? WIDTH - 20 - width : 20 + (column * 360) / Math.max(1, columns.length - 2);
      const top = (index + 1) * ROW;
      const bottom = top + 20 * size;
      return [
        {
          text,
          confidence: row.confidence ?? confidence,
          corners: [...corner(left, top), ...corner(left + width, top), ...corner(left + width, bottom), ...corner(left, bottom)],
        },
      ];
    });
  });
  // The reader doesn't promise any order.
  return { width: side, height: side, lines: lines.reverse() };
}

export const TODAY = '2026-12-14';

export function read(rows: readonly PrintedRow[], photo?: Photo): ParsedReceipt | null {
  return parseReceipt([photoOf(rows, photo)], TODAY);
}
