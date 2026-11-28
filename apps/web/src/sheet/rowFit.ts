// Rows grow to fit wrapped and rotated text, as Sheets grows them, unless a height was set for
// them. The heights are only shown: the document keeps no height for a fitted row.

import type {
  CellFormat,
  CellView,
  Range,
  RowLayout,
  SheetLayout,
  Value,
} from '@usual-office/core';

import { fontPixels, lineHeight, rotatedBox, TEXT_PADDING, textWidth } from './cellStyle.ts';
import { DEFAULT_COLUMN_WIDTH, DEFAULT_ROW_HEIGHT } from './gridGeometry.ts';
import { mergeAt } from './gridSelection.ts';

/** Room above and below the lines of a fitted row. */
const ROW_PADDING = 4;

function shown(value: Value): string {
  switch (value.type) {
    case 'number':
      return String(value.value);
    case 'bool':
      return value.value ? 'TRUE' : 'FALSE';
    case 'empty':
      return '';
    case 'error':
    case 'text':
      return value.value;
  }
}

/** How many lines the text takes, wrapped at spaces (or anywhere in a longer word). */
function lineCount(text: string, format: CellFormat, width: number) {
  if (width <= 0) return 1;
  const space = textWidth(' ', format);
  let lines = 1;
  let used = 0;
  for (const word of text.split(' ')) {
    const size = textWidth(word, format);
    if (used > 0 && used + space + size <= width) {
      used += space + size;
      continue;
    }
    if (used > 0) lines++;
    // A word wider than the line breaks across lines of its own.
    const extra = Math.max(0, Math.ceil(size / width) - 1);
    lines += extra;
    used = size - extra * width;
  }
  return lines;
}

/** The height a cell's text needs, or 0 when it fits any row. */
function needed(text: string, format: CellFormat, width: number) {
  const rotation = format.rotation ?? 0;
  if (rotation === 'vertical') {
    return Math.ceil([...text].length * fontPixels(format) * 1.05 + 2 * TEXT_PADDING);
  }
  if (rotation !== 0) {
    return Math.ceil(rotatedBox(text, format, rotation).outerHeight + ROW_PADDING);
  }
  if (format.wrap === 'wrap') {
    // One pixel is the cell's line, and one is room for the measure differing from the drawing.
    const lines = lineCount(text, format, width - 2 * TEXT_PADDING - 2);
    return lines > 1 ? lines * lineHeight(format) + ROW_PADDING : 0;
  }
  return 0;
}

/**
 * The rows' sizes for the grid's axis, in row order: the heights set, and the fitted heights of
 * rows with wrapped or rotated text and no height set.
 */
export function rowSizes(
  layout: SheetLayout,
  formats: Map<string, CellFormat>,
  cellAt: (row: number, col: number) => CellView | undefined,
  merges: Range[],
): [number, number | undefined, boolean | undefined][] {
  const set = new Map<number, RowLayout>(layout.rows.map((row) => [row.row, row]));
  const widths = new Map(layout.columns.map(({ col, width }) => [col, width]));
  const fitted = new Map<number, number>();
  for (const [key, format] of formats) {
    if (format.wrap !== 'wrap' && (format.rotation ?? 0) === 0) continue;
    const [row = 0, col = 0] = key.split(':').map(Number);
    const own = set.get(row);
    // A height set, or a hidden row, is kept as it is.
    if (own?.height !== undefined || own?.hidden === true) continue;
    // Sheets does not fit rows to merged cells.
    if (mergeAt(merges, row, col) !== undefined) continue;
    const value = cellAt(row, col)?.value;
    const text = value === undefined ? '' : shown(value);
    if (text === '') continue;
    const height = needed(text, format, widths.get(col) ?? DEFAULT_COLUMN_WIDTH);
    if (height > Math.max(DEFAULT_ROW_HEIGHT, fitted.get(row) ?? 0)) fitted.set(row, height);
  }
  const given = layout.rows.map(
    ({ row, height, hidden }) =>
      [row, height, hidden] as [number, number | undefined, boolean | undefined],
  );
  if (fitted.size === 0) return given;
  const sizes = new Map(given.map((entry) => [entry[0], entry]));
  for (const [row, height] of fitted) sizes.set(row, [row, height, sizes.get(row)?.[2]]);
  return [...sizes.values()].toSorted(([a], [b]) => a - b);
}
