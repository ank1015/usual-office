// What is printed, cut into pages: the cells to print, at what scale, which rows and columns
// fall on each page. Sizes are CSS pixels (96 to the inch), as the grid's.

import type {
  BorderLines,
  CellFormat,
  CellView,
  Component,
  Range,
  SheetLayout,
  Workbook,
} from '@usual-office/core';

import { DEFAULT_COLUMN_WIDTH, DEFAULT_ROW_HEIGHT } from '../gridGeometry.ts';
import { contains } from '../gridSelection.ts';

export type PrintSettings = {
  what: 'sheet' | 'workbook' | 'selection';
  paper: keyof typeof PAPERS;
  orientation: 'portrait' | 'landscape';
  scale: 'normal' | 'width' | 'page';
  margins: keyof typeof MARGINS;
  gridlines: boolean;
  repeatFrozenRows: boolean;
};

export const DEFAULT_SETTINGS: PrintSettings = {
  what: 'sheet',
  paper: 'letter',
  orientation: 'portrait',
  scale: 'normal',
  margins: 'normal',
  gridlines: true,
  repeatFrozenRows: true,
};

/** Paper sizes in inches, portrait. */
export const PAPERS = {
  letter: { label: 'Letter (8.5" x 11")', width: 8.5, height: 11 },
  a4: { label: 'A4 (8.3" x 11.7")', width: 8.27, height: 11.69 },
  legal: { label: 'Legal (8.5" x 14")', width: 8.5, height: 14 },
} as const;

/** Margins in inches, as Sheets has them. */
export const MARGINS = {
  normal: { label: 'Normal', top: 0.75, bottom: 0.75, left: 0.7, right: 0.7 },
  narrow: { label: 'Narrow', top: 0.25, bottom: 0.25, left: 0.25, right: 0.25 },
  wide: { label: 'Wide', top: 1, bottom: 1, left: 1, right: 1 },
} as const;

export const DPI = 96;

/** A sheet as it is printed. */
export type SheetData = {
  name: string;
  layout: SheetLayout;
  cells: Map<string, CellView>;
  formats: Map<string, CellFormat>;
  borders: BorderLines;
  merges: Range[];
  components: Component[];
  /** The rows the sheet's filter hides: not printed, as the rows hidden by hand. */
  filtered: Set<number>;
};

export type Page = {
  sheet: SheetData;
  /** The rows on the page, in order: the repeated frozen rows first, if any. */
  rows: number[];
  cols: number[];
  scale: number;
};

export const placeKey = (row: number, col: number) => `${row}:${col}`;

export function readSheet(workbook: Workbook, id: string, name: string): SheetData {
  return {
    name,
    layout: workbook.layout(id),
    cells: new Map(workbook.cells(id).map((c) => [placeKey(c.row, c.col), c])),
    formats: new Map(workbook.formats(id).map((f) => [placeKey(f.row, f.col), f.format])),
    borders: workbook.borders(id),
    merges: workbook.merges(id),
    components: workbook.components(id),
    filtered: new Set(workbook.filteredRows(id)),
  };
}

export function rowHeight(layout: SheetLayout, row: number) {
  return layout.rows.find((r) => r.row === row)?.height ?? DEFAULT_ROW_HEIGHT;
}

export function columnWidth(layout: SheetLayout, col: number) {
  return layout.columns.find((c) => c.col === col)?.width ?? DEFAULT_COLUMN_WIDTH;
}

/** From A1 to the last cell with something to print: an input, a fill, a border or a merge. */
export function usedRange(sheet: SheetData): Range | undefined {
  let endRow = -1;
  let endCol = -1;
  const take = (row: number, col: number) => {
    endRow = Math.max(endRow, row);
    endCol = Math.max(endCol, col);
  };
  for (const cell of sheet.cells.values()) {
    // A spilled value has no input, but prints.
    if (cell.input !== '' || cell.value.type !== 'empty') take(cell.row, cell.col);
  }
  for (const [key, format] of sheet.formats) {
    if (format.fillColor === undefined) continue;
    const [row = 0, col = 0] = key.split(':').map(Number);
    take(row, col);
  }
  // An edge is a cell's top (or left): the line under the last row is that row's.
  for (const e of sheet.borders.horizontal) take(Math.max(0, e.row - 1), e.col);
  for (const e of sheet.borders.vertical) take(e.row, Math.max(0, e.col - 1));
  for (const m of sheet.merges) take(m.endRow, m.endCol);
  for (const comp of sheet.components) {
    take(comp.placement.range.endRow, comp.placement.range.endCol);
  }
  if (endRow < 0) return;
  const { rowCount, columnCount } = sheet.layout;
  return {
    startRow: 0,
    startCol: 0,
    endRow: Math.min(endRow, rowCount - 1),
    endCol: Math.min(endCol, columnCount - 1),
  };
}

/** Cuts sizes into runs that each fit in `room`; one too large for it is a run of its own. */
function cut(items: number[], sizeOf: (item: number) => number, room: number): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  let used = 0;
  for (const item of items) {
    const size = sizeOf(item);
    if (run.length > 0 && used + size > room) {
      runs.push(run);
      run = [];
      used = 0;
    }
    run.push(item);
    used += size;
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/** The size of the printable part of the paper, in pixels. */
export function contentSize(settings: PrintSettings) {
  const paper = PAPERS[settings.paper];
  const margins = MARGINS[settings.margins];
  const landscape = settings.orientation === 'landscape';
  const width = landscape ? paper.height : paper.width;
  const height = landscape ? paper.width : paper.height;
  return {
    paperWidth: width * DPI,
    paperHeight: height * DPI,
    width: (width - margins.left - margins.right) * DPI,
    height: (height - margins.top - margins.bottom) * DPI,
  };
}

/** The pages of a sheet's range: down, then over, as Sheets orders them. */
export function paginate(sheet: SheetData, area: Range, settings: PrintSettings): Page[] {
  const { layout } = sheet;
  const hiddenRows = new Set([
    ...layout.rows.filter((r) => r.hidden).map((r) => r.row),
    ...sheet.filtered,
  ]);
  const hiddenCols = new Set(layout.columns.filter((c) => c.hidden).map((c) => c.col));
  const rows: number[] = [];
  for (let r = area.startRow; r <= area.endRow; r++) if (!hiddenRows.has(r)) rows.push(r);
  const cols: number[] = [];
  for (let c = area.startCol; c <= area.endCol; c++) if (!hiddenCols.has(c)) cols.push(c);
  if (rows.length === 0 || cols.length === 0) return [];

  const height = (r: number) => rowHeight(layout, r);
  const width = (c: number) => columnWidth(layout, c);
  const totalHeight = rows.reduce((sum, r) => sum + height(r), 0);
  const totalWidth = cols.reduce((sum, c) => sum + width(c), 0);
  const room = contentSize(settings);
  const fit =
    settings.scale === 'width'
      ? room.width / totalWidth
      : settings.scale === 'page'
        ? Math.min(room.width / totalWidth, room.height / totalHeight)
        : 1;
  const scale = Math.min(1, fit);

  const frozen =
    settings.repeatFrozenRows && layout.frozenRows > 0
      ? rows.filter((r) => r < layout.frozenRows)
      : [];
  const frozenHeight = frozen.reduce((sum, r) => sum + height(r), 0);
  const roomHeight = room.height / scale;
  // The frozen rows repeat on each page after the first, when they leave room for others.
  const repeat = frozen.length > 0 && frozenHeight < roomHeight / 2;
  const rest = repeat ? rows.filter((r) => r >= layout.frozenRows) : rows;
  let rowRuns: number[][];
  if (repeat) {
    const first = cut(rest, height, roomHeight - frozenHeight);
    rowRuns = first.length === 0 ? [frozen] : first.map((run) => [...frozen, ...run]);
  } else {
    rowRuns = cut(rest, height, roomHeight);
  }
  const colRuns = cut(cols, width, room.width / scale);
  return colRuns.flatMap((pageCols) =>
    rowRuns.map((pageRows) => ({ sheet, rows: pageRows, cols: pageCols, scale })),
  );
}

/** The merge a cell is in, if any. */
export function mergeAt(sheet: SheetData, row: number, col: number) {
  return sheet.merges.find((m) => contains(m, row, col));
}
