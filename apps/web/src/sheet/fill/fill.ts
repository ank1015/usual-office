// Filling, as Google Sheets does it: the fill handle dragged or double-clicked, and Ctrl+D and
// Ctrl+R. Each fill is one change: the cells filled get their inputs (`series.ts`), and the
// formats and borders of the cells they continue.

import {
  type Border,
  type BorderPatch,
  type CellRef,
  type Op,
  type Range,
  translateFormula,
} from '@usual-office/core';

import { isSpilled, valueInput } from '../clipboard.ts';
import { cellKey, type Editor, type SheetView } from '../editor.tsx';
import { contains } from '../gridSelection.ts';
import { linksOf } from '../links/links.ts';
import type { Shortcut } from '../shortcuts.ts';
import { fillLine, type FillMode, type LineCell } from './series.ts';

type Direction = 'down' | 'up' | 'right' | 'left';

const same = (a: Range, b: Range) =>
  a.startRow === b.startRow &&
  a.startCol === b.startCol &&
  a.endRow === b.endRow &&
  a.endCol === b.endCol;

/**
 * The range the fill handle of `source` covers when dragged to the cell `to`: the source
 * stretched to it, down, up, right or left, whichever way it went further; or, dragged back
 * inside, the source cut back to it (the cells left out are cleared).
 */
export function fillTarget(source: Range, to: CellRef): Range {
  const { startRow: r0, endRow: r1, startCol: c0, endCol: c1 } = source;
  const down = to.row > r1 ? to.row - r1 : to.row < r0 ? r0 - to.row : 0;
  const across = to.col > c1 ? to.col - c1 : to.col < c0 ? c0 - to.col : 0;
  if (down === 0 && across === 0) {
    const fewerRows = r1 - to.row;
    const fewerCols = c1 - to.col;
    if (fewerRows === 0 && fewerCols === 0) return source;
    return fewerRows >= fewerCols ? { ...source, endRow: to.row } : { ...source, endCol: to.col };
  }
  if (down >= across) {
    return { ...source, startRow: Math.min(r0, to.row), endRow: Math.max(r1, to.row) };
  }
  return { ...source, startCol: Math.min(c0, to.col), endCol: Math.max(c1, to.col) };
}

/** The cells of `source` the fill to `target` clears: those a fill dragged back leaves out. */
export function clearedBy(source: Range, target: Range): Range | undefined {
  if (target.endRow < source.endRow) return { ...source, startRow: target.endRow + 1 };
  if (target.endCol < source.endCol) return { ...source, startCol: target.endCol + 1 };
}

function directionOf(source: Range, target: Range): Direction | undefined {
  if (target.endRow > source.endRow) return 'down';
  if (target.startRow < source.startRow) return 'up';
  if (target.endCol > source.endCol) return 'right';
  if (target.startCol < source.startCol) return 'left';
}

/** The cells filled: the target's part outside the source. */
function filledArea(source: Range, target: Range, direction: Direction): Range {
  switch (direction) {
    case 'down':
      return { ...target, startRow: source.endRow + 1 };
    case 'up':
      return { ...target, endRow: source.startRow - 1 };
    case 'right':
      return { ...target, startCol: source.endCol + 1 };
    case 'left':
      return { ...target, endCol: source.startCol - 1 };
  }
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * The operations that fill `target` from `source` (a range that holds it, stretched one way;
 * or a part of it, the rest then cleared). Empty when there is nothing to do.
 */
export function fillOps(
  sheet: string,
  view: SheetView,
  source: Range,
  target: Range,
  mode: FillMode,
  /** The sheet's links, by `row:col`: a cell filled gets the link of the cell it continues. */
  links: ReadonlyMap<string, string> = new Map(),
): Op[] {
  if (same(source, target)) return [];
  if (
    contains(source, target.startRow, target.startCol) &&
    contains(source, target.endRow, target.endCol)
  ) {
    const cleared = clearedBy(source, target);
    return cleared === undefined ? [] : [{ type: 'clearCells', sheet, ranges: [cleared] }];
  }
  const direction = directionOf(source, target);
  if (direction === undefined) return [];
  const area = filledArea(source, target, direction);
  const vertical = direction === 'down' || direction === 'up';

  const cells = new Map(
    view.cells.filter((c) => contains(source, c.row, c.col)).map((c) => [cellKey(c.row, c.col), c]),
  );
  const at = (row: number, col: number): LineCell => {
    const cell = cells.get(cellKey(row, col));
    if (cell === undefined) return undefined;
    // A spilled value continues as the value it shows.
    const input = isSpilled(cell) ? valueInput(cell.value) : cell.input;
    return { input, value: cell.value, format: view.formats.get(cellKey(row, col)) };
  };
  const height = source.endRow - source.startRow + 1;
  const width = source.endCol - source.startCol + 1;
  /** The source cell a filled cell continues. */
  const from = (row: number, col: number) => ({
    row: vertical ? source.startRow + mod(row - source.startRow, height) : row,
    col: vertical ? col : source.startCol + mod(col - source.startCol, width),
  });

  const setCells: Op[] = [];
  const lines = vertical ? [area.startCol, area.endCol] : [area.startRow, area.endRow];
  const spots = vertical ? [area.startRow, area.endRow] : [area.startCol, area.endCol];
  const origin = vertical ? source.startRow : source.startCol;
  for (let line = lines[0] ?? 0; line <= (lines[1] ?? -1); line++) {
    const sourceLine = Array.from({ length: vertical ? height : width }, (_, i) =>
      vertical ? at(source.startRow + i, line) : at(line, source.startCol + i),
    );
    const places: number[] = [];
    for (let spot = spots[0] ?? 0; spot <= (spots[1] ?? -1); spot++) places.push(spot - origin);
    const inputs = fillLine(sourceLine, places, mode, (input, offset) =>
      vertical ? translateFormula(input, offset, 0) : translateFormula(input, 0, offset),
    );
    inputs.forEach((input, i) => {
      if (input === undefined) return;
      const spot = (spots[0] ?? 0) + i;
      const [row, col] = vertical ? [spot, line] : [line, spot];
      setCells.push({ type: 'setCell', sheet, row, col, input });
    });
  }

  // The links of the cells continued, as Sheets copies them with the cells.
  const setLinks: Op[] = [];
  for (let row = area.startRow; row <= area.endRow; row++) {
    for (let col = area.startCol; col <= area.endCol; col++) {
      const s = from(row, col);
      const url = links.get(cellKey(s.row, s.col));
      if (url !== undefined) setLinks.push({ type: 'setLink', sheet, row, col, url });
    }
  }

  // The source's merged cells are merged again in each copy of it that fits in the cells filled;
  // those filled over are unmerged first.
  const merges: Op[] = [];
  const along = vertical ? height : width;
  const copies = Math.ceil(
    (vertical ? area.endRow - area.startRow + 1 : area.endCol - area.startCol + 1) / along,
  );
  const forward = direction === 'down' || direction === 'right';
  for (const merge of view.merges) {
    if (!contains(source, merge.startRow, merge.startCol)) continue;
    if (!contains(source, merge.endRow, merge.endCol)) continue;
    for (let k = 1; k <= copies; k++) {
      const shift = (forward ? k : -k) * along;
      const copy = vertical
        ? { ...merge, startRow: merge.startRow + shift, endRow: merge.endRow + shift }
        : { ...merge, startCol: merge.startCol + shift, endCol: merge.endCol + shift };
      if (
        contains(area, copy.startRow, copy.startCol) &&
        contains(area, copy.endRow, copy.endCol)
      ) {
        merges.push({ type: 'merge', sheet, range: copy, how: 'all' });
      }
    }
  }
  const unmerge: Op[] = view.merges.some(
    (m) =>
      m.startRow <= area.endRow &&
      area.startRow <= m.endRow &&
      m.startCol <= area.endCol &&
      area.startCol <= m.endCol,
  )
    ? [{ type: 'unmerge', sheet, range: area }]
    : [];

  // Formats and borders of the cells continued, as each cell's own.
  const above = new Map(view.borders.horizontal.map((e) => [cellKey(e.row, e.col), e.border]));
  const before = new Map(view.borders.vertical.map((e) => [cellKey(e.row, e.col), e.border]));
  const formats: Op[] = [];
  const borders: Op[] = [];
  for (let row = area.startRow; row <= area.endRow; row++) {
    for (let col = area.startCol; col <= area.endCol; col++) {
      const s = from(row, col);
      const range = { startRow: row, startCol: col, endRow: row, endCol: col };
      const format = view.formats.get(cellKey(s.row, s.col));
      if (format !== undefined) formats.push({ type: 'setFormat', sheet, range, format });
      const sides: [keyof BorderPatch, Border | undefined][] = [
        ['top', above.get(cellKey(s.row, s.col))],
        ['bottom', above.get(cellKey(s.row + 1, s.col))],
        ['left', before.get(cellKey(s.row, s.col))],
        ['right', before.get(cellKey(s.row, s.col + 1))],
      ];
      const patch: BorderPatch = {};
      for (const [side, border] of sides) if (border !== undefined) patch[side] = border;
      if (Object.keys(patch).length > 0)
        borders.push({ type: 'setBorders', sheet, range, borders: patch });
    }
  }
  // The lines inside the cells filled and around them go, but not the one they share with the
  // source: that is the source's own.
  const clearLines: BorderPatch = {
    innerHorizontal: null,
    innerVertical: null,
    top: null,
    bottom: null,
    left: null,
    right: null,
  };
  const near = { down: 'top', up: 'bottom', right: 'left', left: 'right' } as const;
  delete clearLines[near[direction]];

  return [
    ...unmerge,
    { type: 'clearCells', sheet, ranges: [area] },
    { type: 'clearFormat', sheet, range: area },
    { type: 'setBorders', sheet, range: area, borders: clearLines },
    ...merges,
    ...setCells,
    ...setLinks,
    ...formats,
    ...borders,
  ];
}

/** Fills the selection's single range to `target`, as one change, and selects the target. */
export function fillTo(editor: Editor, target: Range, mode: FillMode) {
  const { selection, sheet, view } = editor;
  if (selection.prior.length > 0 || same(selection.last, target)) return;
  const ops = fillOps(sheet, view, selection.last, target, mode, linksOf(editor));
  if (ops.length > 0 && !editor.apply(ops)) return;
  const active = contains(target, selection.active.row, selection.active.col)
    ? selection.active
    : { row: target.startRow, col: target.startCol };
  editor.setSelection({ active, prior: [], last: target });
}

/**
 * Where double-clicking the fill handle fills down to: as far as the data in the column to the
 * left goes (or, with none there, the column to the right), stopping before a cell that already
 * holds something. `undefined` when there is nowhere to fill.
 */
export function fillDownTarget(view: SheetView, source: Range): Range | undefined {
  const { rowCount, columnCount } = view.layout;
  if (source.endRow + 1 >= rowCount) return;
  const filled = new Set(view.cells.map((c) => cellKey(c.row, c.col)));
  const has = (row: number, col: number) => filled.has(cellKey(row, col));
  const next = source.endRow + 1;
  const beside = [source.startCol - 1, source.endCol + 1].find(
    (col) => col >= 0 && col < columnCount && has(next, col),
  );
  if (beside === undefined) return;
  let end = source.endRow;
  while (end + 1 < rowCount && has(end + 1, beside)) {
    const row = end + 1;
    let taken = false;
    for (let col = source.startCol; col <= source.endCol; col++) taken ||= has(row, col);
    if (taken) break;
    end = row;
  }
  return end === source.endRow ? undefined : { ...source, endRow: end };
}

/**
 * Ctrl+D (`down`) and Ctrl+R: each selected range gets its top row (left column) copied into
 * the rest; a range of one row (column) gets the row above (column left of) it.
 */
export function fillCopy(editor: Editor, down: boolean) {
  const { sheet, view } = editor;
  const ops = editor.ranges.flatMap((range) => {
    const first = down ? range.startRow : range.startCol;
    const last = down ? range.endRow : range.endCol;
    if (first === last && first === 0) return [];
    const line = first === last ? first - 1 : first;
    const source = down
      ? { ...range, startRow: line, endRow: line }
      : { ...range, startCol: line, endCol: line };
    const target = down ? { ...range, startRow: line } : { ...range, startCol: line };
    return fillOps(sheet, view, source, target, { series: false }, linksOf(editor));
  });
  if (ops.length > 0) editor.apply(ops);
}

export const fillShortcuts: Shortcut[] = [
  { keys: 'mod+d', run: (editor) => fillCopy(editor, true) },
  { keys: 'mod+r', run: (editor) => fillCopy(editor, false) },
];
