// What a column's filter dropdown lists and reads: the column's values, as their cells show
// them, whether each is shown now, and its kind (number, date, text); and the colours its
// cells have.

import {
  type CellFormat,
  type CellView,
  type Filter,
  type Value,
  Workbook,
} from '@usual-office/core';

import type { CellFormats } from '../sheetData.ts';
import { type ColumnKind, isDateFormat } from './filterRules.ts';

export type ListedValue = {
  text: string;
  value: Value | undefined;
  kind: ColumnKind | undefined;
  /** Whether a row with it is shown now: checked in the list. */
  shown: boolean;
};

/**
 * The rows of the filter (below its header) another column's criteria hide: the ones whose
 * values this column's list leaves out, as Excel does. Worked out on a copy of the workbook
 * without this column's criteria; the document itself is not changed.
 */
function hiddenByOthers(workbook: Workbook, sheet: string, filter: Filter, column: number) {
  if (!filter.criteria.some((c) => c.column !== column)) return new Set<number>();
  if (!filter.criteria.some((c) => c.column === column)) {
    return new Set(workbook.filteredRows(sheet));
  }
  using copy = Workbook.fromJson(workbook.toJson());
  copy.apply({ type: 'setFilterCriteria', sheet, column, criteria: null });
  return new Set(copy.filteredRows(sheet));
}

function rank(value: Value | undefined) {
  switch (value?.type) {
    case undefined:
    case 'empty':
      return 5;
    case 'number':
      return 1;
    case 'text':
      return value.value === '' ? 5 : 2;
    case 'bool':
      return 3;
    case 'error':
      return 4;
  }
}

/** Numbers (and dates) smallest first, text A to Z, booleans, errors, then (Blanks), as Excel. */
function compare(a: ListedValue, b: ListedValue) {
  const order = rank(a.value) - rank(b.value);
  if (order !== 0) return order;
  if (a.value?.type === 'number' && b.value?.type === 'number')
    return a.value.value - b.value.value;
  return a.text.localeCompare(b.text, undefined, { sensitivity: 'base', numeric: true });
}

function kindOfCell(cell: CellView | undefined, format: CellFormat | undefined) {
  const value = cell?.value;
  if (value === undefined || value.type === 'empty') return undefined;
  if (value.type === 'text') return value.value === '' ? undefined : 'text';
  if (value.type === 'number') return isDateFormat(format?.numberFormat) ? 'date' : 'number';
  return 'text';
}

/**
 * The column's values in the filter's rows below its header, each once. The rows are read by
 * the cells the column has, so a filter over whole columns reads only what is in them: the rows
 * without a cell are all (Blanks).
 */
export function columnValues(
  workbook: Workbook,
  sheet: string,
  filter: Filter,
  column: number,
  cells: CellView[],
  formats: Pick<CellFormats, 'at'>,
): ListedValue[] {
  const { startRow, endRow } = filter.range;
  const others = hiddenByOthers(workbook, sheet, filter, column);
  const hidden = new Set(workbook.filteredRows(sheet));
  const inColumn = new Map<number, CellView>();
  for (const cell of cells) {
    if (cell.col === column && cell.row > startRow && cell.row <= endRow) {
      inColumn.set(cell.row, cell);
    }
  }
  const found = new Map<string, ListedValue>();
  const list = (
    text: string,
    value: Value | undefined,
    kind: ColumnKind | undefined,
    shown: boolean,
  ) => {
    const listed = found.get(text);
    if (listed === undefined) found.set(text, { text, value, kind, shown });
    else listed.shown ||= shown;
  };
  for (const [row, cell] of [...inColumn].toSorted(([a], [b]) => a - b)) {
    if (others.has(row)) continue;
    const kind = kindOfCell(cell, formats.at(row, column));
    list(cell.display, cell.value, kind, !hidden.has(row));
  }
  // The rows without a cell, counted rather than walked.
  const inRange = (row: number) => row > startRow && row <= endRow && !inColumn.has(row);
  const skipped = [...others].filter(inRange);
  const blanks = endRow - startRow - inColumn.size - skipped.length;
  if (blanks > 0) {
    const hiddenBlanks = [...hidden].filter((row) => inRange(row) && !others.has(row)).length;
    list('', undefined, undefined, blanks > hiddenBlanks);
  }
  return [...found.values()].toSorted(compare);
}

/**
 * The fill (or text) colours the column's cells below the header have, as `#rrggbb`, and
 * whether some have none (No Fill, Automatic).
 */
export function columnColors(
  filter: Filter,
  column: number,
  formats: Pick<CellFormats, 'within'>,
  target: 'fill' | 'text',
): { colors: string[]; none: boolean } {
  const colors = new Set<string>();
  const { startRow, endRow } = filter.range;
  const below = { startRow: startRow + 1, endRow, startCol: column, endCol: column };
  // The formats' rectangles, not the rows: the filter may be over whole columns.
  let colored = 0;
  for (const { range, format } of formats.within(below)) {
    const color = target === 'fill' ? format.fillColor : format.textColor;
    if (color === undefined) continue;
    colors.add(color.toLowerCase());
    colored += range.endRow - range.startRow + 1;
  }
  return { colors: [...colors].toSorted(), none: colored < endRow - startRow };
}
