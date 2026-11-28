// What a column's filter menu lists and reads: the column's values, as their cells show them,
// with how many rows have each; the colours its cells have; and its conditions, as Sheets
// names them, read from and turned into what the engine takes.

import {
  type CellFormat,
  type CellView,
  type Condition,
  type Filter,
  formatNumber,
  type Value,
  Workbook,
} from '@usual-office/core';

import { cellKey } from '../editor.tsx';

export type ListedValue = { text: string; count: number; value: Value | undefined };

/**
 * The rows of the filter (below its header) another column's criteria hide: the ones whose
 * values this column's menu leaves out, as Sheets does. Worked out on a copy of the workbook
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
      return 0;
    case 'number':
      return 1;
    case 'text':
      return value.value === '' ? 0 : 2;
    case 'bool':
      return 3;
    case 'error':
      return 4;
  }
}

/** Blanks first, then numbers (and dates) smallest first, text A to Z, booleans, errors. */
function compare(a: ListedValue, b: ListedValue) {
  const order = rank(a.value) - rank(b.value);
  if (order !== 0) return order;
  if (a.value?.type === 'number' && b.value?.type === 'number')
    return a.value.value - b.value.value;
  return a.text.localeCompare(b.text, undefined, { sensitivity: 'base', numeric: true });
}

/** The column's values in the filter's rows below its header, each once, with its count. */
export function columnValues(
  workbook: Workbook,
  sheet: string,
  filter: Filter,
  column: number,
  cells: CellView[],
): ListedValue[] {
  const { startRow, endRow } = filter.range;
  const others = hiddenByOthers(workbook, sheet, filter, column);
  const inColumn = new Map<number, CellView>();
  for (const cell of cells) {
    if (cell.col === column && cell.row > startRow && cell.row <= endRow) {
      inColumn.set(cell.row, cell);
    }
  }
  const found = new Map<string, ListedValue>();
  for (let row = startRow + 1; row <= endRow; row++) {
    if (others.has(row)) continue;
    const cell = inColumn.get(row);
    const text = cell?.display ?? '';
    const listed = found.get(text);
    if (listed === undefined) found.set(text, { text, count: 1, value: cell?.value });
    else listed.count++;
  }
  return [...found.values()].toSorted(compare);
}

/** The fill (or text) colours the column's cells below the header have, as `#rrggbb`. */
export function columnColors(
  filter: Filter,
  column: number,
  formats: Map<string, CellFormat>,
  target: 'fill' | 'text',
): string[] {
  const colors = new Set<string>();
  for (let row = filter.range.startRow + 1; row <= filter.range.endRow; row++) {
    const format = formats.get(cellKey(row, column));
    const color = target === 'fill' ? format?.fillColor : format?.textColor;
    if (color !== undefined) colors.add(color.toLowerCase());
  }
  return [...colors].toSorted();
}

export type ConditionType = Condition['type'] | 'none';

/** Sheets' conditions, in its order, with its names. */
export const CONDITIONS: [ConditionType, string][] = [
  ['none', 'None'],
  ['isEmpty', 'Is empty'],
  ['isNotEmpty', 'Is not empty'],
  ['textContains', 'Text contains'],
  ['textDoesNotContain', 'Text does not contain'],
  ['textStartsWith', 'Text starts with'],
  ['textEndsWith', 'Text ends with'],
  ['textIsExactly', 'Text is exactly'],
  ['dateIs', 'Date is'],
  ['dateIsBefore', 'Date is before'],
  ['dateIsAfter', 'Date is after'],
  ['greaterThan', 'Greater than'],
  ['greaterThanOrEqualTo', 'Greater than or equal to'],
  ['lessThan', 'Less than'],
  ['lessThanOrEqualTo', 'Less than or equal to'],
  ['equalTo', 'Is equal to'],
  ['notEqualTo', 'Is not equal to'],
  ['between', 'Is between'],
  ['notBetween', 'Is not between'],
  ['customFormula', 'Custom formula is'],
];

/** How many value boxes a condition has. */
export function boxesOf(type: ConditionType): 0 | 1 | 2 {
  if (type === 'none' || type === 'isEmpty' || type === 'isNotEmpty') return 0;
  return type === 'between' || type === 'notBetween' ? 2 : 1;
}

const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

/** A date as people type it (`1/2/2027`, `2027-01-02`, or a day number) as a day number. */
export function parseDate(text: string): number | undefined {
  const t = text.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  let y: number;
  let m: number;
  let d: number;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (us) [m, d, y] = [Number(us[1]), Number(us[2]), Number(us[3])];
  else if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else return undefined;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return;
  return (at.getTime() - EPOCH) / DAY;
}

function parseNumber(text: string): number | undefined {
  const t = text.trim().replaceAll(',', '');
  if (t === '') return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** A condition's boxes, as the menu shows them. */
export function boxesFor(condition: Condition | undefined): [string, string] {
  if (condition === undefined) return ['', ''];
  switch (condition.type) {
    case 'isEmpty':
    case 'isNotEmpty':
      return ['', ''];
    case 'textContains':
    case 'textDoesNotContain':
    case 'textStartsWith':
    case 'textEndsWith':
    case 'textIsExactly':
      return [condition.value, ''];
    case 'dateIs':
    case 'dateIsBefore':
    case 'dateIsAfter':
      return [formatNumber(condition.date, { kind: 'date' }).text, ''];
    case 'between':
    case 'notBetween':
      return [String(condition.low), String(condition.high)];
    case 'customFormula':
      return [condition.formula, ''];
    default:
      return [String(condition.value), ''];
  }
}

/**
 * The condition the menu's choice and boxes make: `null` for None, `undefined` when a box does
 * not hold what the condition needs (a number, a date, a formula).
 */
export function conditionOf(
  type: ConditionType,
  first: string,
  second: string,
): Condition | null | undefined {
  switch (type) {
    case 'none':
      return null;
    case 'isEmpty':
    case 'isNotEmpty':
      return { type };
    case 'textContains':
    case 'textDoesNotContain':
    case 'textStartsWith':
    case 'textEndsWith':
    case 'textIsExactly':
      return { type, value: first };
    case 'dateIs':
    case 'dateIsBefore':
    case 'dateIsAfter': {
      const date = parseDate(first);
      return date === undefined ? undefined : { type, date };
    }
    case 'between':
    case 'notBetween': {
      const low = parseNumber(first);
      const high = parseNumber(second);
      return low === undefined || high === undefined ? undefined : { type, low, high };
    }
    case 'customFormula': {
      const formula = first.trim();
      return formula.startsWith('=') && formula.length > 1 ? { type, formula } : undefined;
    }
    default: {
      const value = parseNumber(first);
      return value === undefined ? undefined : { type, value };
    }
  }
}
