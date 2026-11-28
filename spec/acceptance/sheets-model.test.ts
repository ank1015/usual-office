// The acceptance tests of spec/sheets/model.md, through the engine. They use what the engine
// does not have yet (formats, borders, merges, layout): until it does, they do not compile.

import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import { CoreError, fromA1, Workbook } from '../../packages/core/src/index.ts';

function first(workbook: Workbook): string {
  return workbook.sheets()[0]?.id ?? '';
}

/** A range by its addresses, such as `range('A1', 'B3')`. */
function range(from: string, to: string = from) {
  const a = fromA1(from);
  const b = fromA1(to);
  return { startRow: a.row, startCol: a.col, endRow: b.row, endCol: b.col };
}

function setInput(workbook: Workbook, address: string, input: string, sheet = first(workbook)) {
  const { row, col } = fromA1(address);
  workbook.apply({ type: 'setCell', sheet, row, col, input });
}

function inputOf(workbook: Workbook, address: string, sheet = first(workbook)) {
  const { row, col } = fromA1(address);
  return workbook.cells(sheet).find((c) => c.row === row && c.col === col)?.input;
}

/** The error code an operation is refused with: it must be refused. */
function refusedWith(fn: () => void): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof CoreError) return error.code;
    throw error;
  }
  throw new Error('it was not refused');
}

describe('[SHEETS-MODEL-001] cell formats', () => {
  test('setFormat sets what it is given on every cell of the range, and leaves the rest', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({
      type: 'setFormat',
      sheet,
      range: range('A1', 'B2'),
      format: { bold: true, fontSize: 14, textColor: '#1e6b45' },
    });
    workbook.apply({ type: 'setFormat', sheet, range: range('B2'), format: { italic: true } });

    const base = { bold: true, fontSize: 14, textColor: '#1e6b45' };
    const patched = { ...base, italic: true };
    // The four cells in A1:B2, in row then column order, with only B2 patched.
    expect(workbook.formats(sheet)).toEqual([
      { row: 0, col: 0, format: base },
      { row: 0, col: 1, format: base },
      { row: 1, col: 0, format: base },
      { row: 1, col: 1, format: patched },
    ]);
    expect(workbook.format(sheet, 1, 1)).toEqual(patched);
    expect(workbook.format(sheet, 2, 2)).toEqual({});
  });

  test('every attribute can be set, and null unsets one', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    const format = {
      numberFormat: { kind: 'custom', pattern: '#,##0.00' },
      fontFamily: 'Inter',
      fontSize: 10,
      italic: false,
      strikethrough: true,
      underline: true,
      textColor: '#aBcDeF',
      fillColor: '#FFeeAA',
      horizontalAlign: 'center',
      verticalAlign: 'top',
      wrap: 'clip',
      rotation: 45,
    } as const;
    workbook.apply({
      type: 'setFormat',
      sheet,
      range: range('A1'),
      format: { ...format, bold: true },
    });
    const normalized = { ...format, textColor: '#abcdef', fillColor: '#ffeeaa' };
    expect(workbook.format(sheet, 0, 0)).toEqual({ ...normalized, bold: true });

    workbook.apply({
      type: 'setFormat',
      sheet,
      range: range('A1'),
      format: { rotation: 'vertical' },
    });
    expect(workbook.format(sheet, 0, 0).rotation).toBe('vertical');

    workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format: { bold: null } });
    expect(workbook.format(sheet, 0, 0)).toEqual({ ...normalized, rotation: 'vertical' });
    workbook.apply({ type: 'setFormat', sheet, range: range('B1'), format: { bold: true } });
    workbook.apply({ type: 'setFormat', sheet, range: range('B1'), format: { bold: null } });
    // Unsetting B1's only attribute also drops B1 from the list.
    expect(workbook.formats(sheet)).toHaveLength(1);
    expect(workbook.format(sheet, 0, 1)).toEqual({});
  });

  test('a custom pattern is read back verbatim without checking its syntax', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    // Leading spaces and a quote with no closing quote are data for this API.
    const numberFormat = { kind: 'custom', pattern: '  "unterminated' } as const;
    workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format: { numberFormat } });
    expect(workbook.format(sheet, 0, 0)).toEqual({ numberFormat });
  });

  test('number format kinds and the endpoints for size and rotation are accepted', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    for (const kind of [
      'automatic',
      'number',
      'percent',
      'scientific',
      'accounting',
      'financial',
      'currency',
      'currencyRounded',
      'date',
      'time',
      'dateTime',
      'duration',
      'text',
    ] as const) {
      const numberFormat = { kind };
      workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format: { numberFormat } });
      expect(workbook.format(sheet, 0, 0)).toEqual({ numberFormat });
    }
    for (const format of [
      { fontSize: 1, rotation: -90 },
      { fontSize: 400, rotation: 90 },
    ]) {
      workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format });
      expect(workbook.format(sheet, 0, 0)).toMatchObject(format);
    }
  });

  test('clearFormat unsets every attribute in its range, without changing inputs', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A1', 'hello');
    const format = { bold: true, fontSize: 14 };
    workbook.apply({ type: 'setFormat', sheet, range: range('A1', 'B2'), format });
    setInput(workbook, 'A1', 'changed');
    expect(workbook.format(sheet, 0, 0)).toEqual(format);
    // A2 has no input, and keeps its format.
    expect(workbook.format(sheet, 1, 0)).toEqual(format);

    workbook.apply({ type: 'clearFormat', sheet, range: range('A1', 'A2') });
    // Only B1 and B2 are outside the cleared range.
    expect(workbook.formats(sheet)).toEqual([
      { row: 0, col: 1, format },
      { row: 1, col: 1, format },
    ]);
    expect(inputOf(workbook, 'A1')).toBe('changed');
  });

  test('values out of their bounds are refused, and change nothing', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    for (const invalid of [
      { fontSize: 0 },
      { fontSize: 401 },
      { textColor: 'red' },
      { fillColor: '#FFF' },
      { rotation: 100 },
      { rotation: -91 },
      { numberFormat: { kind: 'custom' } },
    ]) {
      const format = { bold: true, ...invalid };
      expect(
        refusedWith(() =>
          workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format } as never),
        ),
        JSON.stringify(format),
      ).toBe('invalid_format');
      expect(workbook.formats(sheet)).toEqual([]);
    }
  });

  test('reversed and out-of-sheet ranges are refused without changing formats', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    for (const bounds of [
      range('A2', 'A1'),
      range('B1', 'A1'),
      // Row and column counts are one more than the last valid indexes.
      { ...range('A1'), endRow: 1_048_576 },
      { ...range('A1'), endCol: 16_384 },
    ]) {
      expect(
        refusedWith(() =>
          workbook.apply({ type: 'setFormat', sheet, range: bounds, format: { bold: true } }),
        ),
      ).toBe('out_of_bounds');
      expect(workbook.formats(sheet)).toEqual([]);
    }
  });
});

describe('[SHEETS-MODEL-002] borders', () => {
  const thin = { style: 'solid', color: '#000000' } as const;
  const thick = { style: 'solidThick', color: '#1e6b45' } as const;

  test('outer and inner lines of a range are the lines between its cells', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    const borders = {
      top: thin,
      bottom: { style: 'solidMedium', color: '#111111' },
      left: thick,
      right: { style: 'dashed', color: '#222222' },
      innerHorizontal: { style: 'dotted', color: '#333333' },
      innerVertical: { style: 'double', color: '#444444' },
    } as const;
    workbook.apply({ type: 'setBorders', sheet, range: range('B2', 'C3'), borders });
    const { horizontal, vertical } = workbook.borders(sheet);
    // Horizontal lines: above rows 2, 3 and 4 (row indexes 1, 2, 3), in columns B and C (1, 2).
    expect(horizontal).toEqual([
      { row: 1, col: 1, border: borders.top },
      { row: 1, col: 2, border: borders.top },
      { row: 2, col: 1, border: borders.innerHorizontal },
      { row: 2, col: 2, border: borders.innerHorizontal },
      { row: 3, col: 1, border: borders.bottom },
      { row: 3, col: 2, border: borders.bottom },
    ]);
    // Vertical lines: left of columns B, C and D (1, 2, 3), in rows 2 and 3 (1, 2).
    expect(vertical).toEqual([
      { row: 1, col: 1, border: borders.left },
      { row: 1, col: 2, border: borders.innerVertical },
      { row: 1, col: 3, border: borders.right },
      { row: 2, col: 1, border: borders.left },
      { row: 2, col: 2, border: borders.innerVertical },
      { row: 2, col: 3, border: borders.right },
    ]);
  });

  test('the bottom of A1 and the top of A2 are one line; null takes a border off', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('A1'),
      borders: { top: thin, bottom: thin, left: thin },
    });
    workbook.apply({ type: 'setBorders', sheet, range: range('A2'), borders: { top: thick } });
    expect(workbook.borders(sheet).horizontal).toEqual([
      { row: 0, col: 0, border: thin },
      { row: 1, col: 0, border: thick },
    ]);

    workbook.apply({ type: 'setBorders', sheet, range: range('A2'), borders: { top: null } });
    // Only A2's top edge (the shared line at row index 1) is cleared.
    expect(workbook.borders(sheet)).toEqual({
      horizontal: [{ row: 0, col: 0, border: thin }],
      vertical: [{ row: 0, col: 0, border: thin }],
    });
  });

  test('mixed-case border colours are normalized; invalid colours change nothing', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('A1'),
      borders: { top: { ...thin, color: '#aB12Cd' } },
    });
    const expected = {
      horizontal: [{ row: 0, col: 0, border: { ...thin, color: '#ab12cd' } }],
      vertical: [],
    };
    expect(workbook.borders(sheet)).toEqual(expected);
    expect(
      refusedWith(() =>
        workbook.apply({
          type: 'setBorders',
          sheet,
          range: range('A1'),
          borders: { top: null, right: { ...thin, color: '#abc' } },
        }),
      ),
    ).toBe('invalid_format');
    expect(workbook.borders(sheet)).toEqual(expected);
  });

  test('lines not given are left as they were', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'setBorders', sheet, range: range('A1'), borders: { left: thin } });
    workbook.apply({ type: 'setBorders', sheet, range: range('A1'), borders: { right: thick } });
    expect(workbook.borders(sheet).vertical).toEqual([
      { row: 0, col: 0, border: thin },
      { row: 0, col: 1, border: thick },
    ]);
  });
});

describe('[SHEETS-MODEL-003] merged cells', () => {
  test('merging all keeps the top-left input only', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A1', 'kept');
    for (const cell of ['B1', 'A2', 'B2']) setInput(workbook, cell, 'removed');
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'B2'), how: 'all' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'B2')]);
    expect(inputOf(workbook, 'A1')).toBe('kept');
    for (const cell of ['B1', 'A2', 'B2']) expect(inputOf(workbook, cell)).toBeUndefined();
    expect(refusedWith(() => setInput(workbook, 'B1', 'x'))).toBe('invalid_merge');
    expect(inputOf(workbook, 'B1')).toBeUndefined();
    setInput(workbook, 'A1', 'changed');
    expect(inputOf(workbook, 'A1')).toBe('changed');
  });

  test('merging horizontally or vertically makes one merge per row or column', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    for (const cell of ['A1', 'B1', 'C1', 'A2', 'B2', 'C2']) setInput(workbook, cell, cell);
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'C2'), how: 'horizontally' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'C1'), range('A2', 'C2')]);
    // The first cell of each row (A1, A2) is kept.
    expect(workbook.cells(sheet).map((cell) => cell.input)).toEqual(['A1', 'A2']);
    workbook.apply({ type: 'unmerge', sheet, range: range('A1', 'C2') });
    for (const cell of ['B1', 'C1', 'B2', 'C2']) setInput(workbook, cell, cell);
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'C2'), how: 'vertically' });
    expect(workbook.merges(sheet)).toEqual([
      range('A1', 'A2'),
      range('B1', 'B2'),
      range('C1', 'C2'),
    ]);
    // This time the first cell of each column (A1, B1, C1) is kept.
    expect(workbook.cells(sheet).map((cell) => cell.input)).toEqual(['A1', 'B1', 'C1']);
  });

  test('a merge partly over another is refused; one over others whole replaces them', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'merge', sheet, range: range('C3', 'D4'), how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: range('B2', 'C2'), how: 'all' });
    setInput(workbook, 'B2', 'kept until replaced');
    expect(
      refusedWith(() =>
        workbook.apply({ type: 'merge', sheet, range: range('A1', 'B2'), how: 'all' }),
      ),
    ).toBe('invalid_merge');
    // Listed by top-left cell, not in the order the merges were added.
    expect(workbook.merges(sheet)).toEqual([range('B2', 'C2'), range('C3', 'D4')]);
    expect(inputOf(workbook, 'B2')).toBe('kept until replaced');
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'D4'), how: 'all' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'D4')]);
    expect(inputOf(workbook, 'B2')).toBeUndefined();
    setInput(workbook, 'F6', 'one cell');
    workbook.apply({ type: 'merge', sheet, range: range('F6'), how: 'all' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'D4')]);
    expect(inputOf(workbook, 'F6')).toBe('one cell');
  });

  test('a request strictly inside a merge does nothing; the whole range can be split', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A1', 'kept');
    const existing = range('A1', 'B2');
    workbook.apply({ type: 'merge', sheet, range: existing, how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: range('A2', 'B2'), how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: range('B2'), how: 'all' });
    expect(workbook.merges(sheet)).toEqual([existing]);
    expect(inputOf(workbook, 'A1')).toBe('kept');

    workbook.apply({ type: 'merge', sheet, range: existing, how: 'horizontally' });
    // The requested range covers the old merge, although neither resulting row covers it.
    expect(workbook.merges(sheet)).toEqual([range('A1', 'B1'), range('A2', 'B2')]);
    expect(inputOf(workbook, 'A1')).toBe('kept');
  });

  test('single-cell pieces of horizontal and vertical merges are omitted', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A2', 'row 2');
    setInput(workbook, 'B3', 'column B');
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'A2'), how: 'horizontally' });
    workbook.apply({ type: 'merge', sheet, range: range('A3', 'B3'), how: 'vertically' });
    expect(workbook.merges(sheet)).toEqual([]);
    expect(inputOf(workbook, 'A2')).toBe('row 2');
    expect(inputOf(workbook, 'B3')).toBe('column B');
  });

  test('unmerging undoes every merge the range touches', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A1', 'left');
    setInput(workbook, 'D1', 'right');
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'B2'), how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: range('D1', 'E2'), how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: range('G1', 'H1'), how: 'all' });
    // B2:D2 touches both two-row merges, but not G1:H1.
    workbook.apply({ type: 'unmerge', sheet, range: range('B2', 'D2') });
    expect(workbook.merges(sheet)).toEqual([range('G1', 'H1')]);
    expect(inputOf(workbook, 'A1')).toBe('left');
    expect(inputOf(workbook, 'D1')).toBe('right');
  });
});

describe('[SHEETS-MODEL-004] rows and columns', () => {
  test('widths, heights, hidden ones and frozen ones are what is set', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    expect(workbook.layout(sheet)).toEqual({
      rowCount: 1000,
      columnCount: 26,
      columns: [],
      rows: [],
      frozenRows: 0,
      frozenColumns: 0,
    });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 1, end: 2, width: 150 });
    workbook.apply({ type: 'setRowHeight', sheet, start: 0, end: 0, height: 40 });
    workbook.apply({ type: 'hideColumns', sheet, start: 2, end: 3 });
    workbook.apply({ type: 'hideRows', sheet, start: 5, end: 6 });
    workbook.apply({ type: 'freeze', sheet, rows: 1, columns: 2 });
    expect(workbook.layout(sheet)).toEqual({
      rowCount: 1000,
      columnCount: 26,
      columns: [
        { col: 1, width: 150 },
        { col: 2, width: 150, hidden: true },
        { col: 3, hidden: true },
      ],
      rows: [
        { row: 0, height: 40 },
        { row: 5, hidden: true },
        { row: 6, hidden: true },
      ],
      frozenRows: 1,
      frozenColumns: 2,
    });

    workbook.apply({ type: 'showColumns', sheet, start: 0, end: 10 });
    workbook.apply({ type: 'showRows', sheet, start: 5, end: 5 });
    workbook.apply({ type: 'freeze', sheet, rows: 0, columns: 0 });
    expect(workbook.layout(sheet)).toEqual({
      rowCount: 1000,
      columnCount: 26,
      columns: [
        { col: 1, width: 150 },
        { col: 2, width: 150 },
      ],
      rows: [
        { row: 0, height: 40 },
        { row: 6, hidden: true },
      ],
      frozenRows: 0,
      frozenColumns: 0,
    });
  });

  test('the endpoints for sizes and the maximum freeze counts are accepted', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'setColumnWidth', sheet, start: 1, end: 1, width: 2000 });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 0, end: 0, width: 2 });
    workbook.apply({ type: 'setRowHeight', sheet, start: 1, end: 1, height: 2000 });
    workbook.apply({ type: 'setRowHeight', sheet, start: 0, end: 0, height: 2 });
    workbook.apply({ type: 'setSheetSize', sheet, rows: 1000, columns: 200 });
    workbook.apply({ type: 'freeze', sheet, rows: 100, columns: 100 });
    // Although index 1 was set first, the layout lists index 0 first.
    expect(workbook.layout(sheet)).toEqual({
      rowCount: 1000,
      columnCount: 200,
      columns: [
        { col: 0, width: 2 },
        { col: 1, width: 2000 },
      ],
      rows: [
        { row: 0, height: 2 },
        { row: 1, height: 2000 },
      ],
      frozenRows: 100,
      frozenColumns: 100,
    });
  });

  test('sizes and freezing out of their bounds are refused without changing the layout', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    for (const op of [
      { type: 'setColumnWidth', sheet, start: 0, end: 0, width: 1 },
      { type: 'setColumnWidth', sheet, start: 0, end: 0, width: 2001 },
      { type: 'setColumnWidth', sheet, start: 0, end: 0, width: 2.5 },
      { type: 'setColumnWidth', sheet, start: 2, end: 1, width: 100 },
      { type: 'setRowHeight', sheet, start: 0, end: 0, height: 1 },
      { type: 'setRowHeight', sheet, start: 0, end: 0, height: 2001 },
      { type: 'setRowHeight', sheet, start: 0, end: 0, height: 2.5 },
      { type: 'hideRows', sheet, start: 2, end: 1 },
      { type: 'hideColumns', sheet, start: 16_384, end: 16_384 },
      { type: 'freeze', sheet, rows: 101, columns: 2 },
      { type: 'freeze', sheet, rows: 2, columns: 101 },
    ] as const) {
      expect(
        refusedWith(() => workbook.apply(op)),
        op.type,
      ).toBe('out_of_bounds');
      expect(workbook.layout(sheet)).toEqual({
        rowCount: 1000,
        columnCount: 26,
        columns: [],
        rows: [],
        frozenRows: 0,
        frozenColumns: 0,
      });
    }
  });
});

describe('[SHEETS-MODEL-004] a sheet has a size', () => {
  test('starts at 1000 by 26, can be set, and grows to fit a new input', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 1000, columnCount: 26 });
    workbook.apply({ type: 'addSheet', id: 'new', name: 'New' });
    expect(workbook.layout('new')).toMatchObject({ rowCount: 1000, columnCount: 26 });

    workbook.apply({ type: 'setSheetSize', sheet, rows: 2000, columns: 30 });
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 2000, columnCount: 30 });

    // Zero-based row 4999 and column 39 need 5000 rows and 40 columns.
    workbook.apply({ type: 'setCell', sheet, row: 4999, col: 39, input: 'far' });
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 5000, columnCount: 40 });
    expect(workbook.cells(sheet)).toMatchObject([{ row: 4999, col: 39, input: 'far' }]);
    expect(workbook.layout('new')).toMatchObject({ rowCount: 1000, columnCount: 26 });
  });

  test('grows to fit a format, a border, or a merge', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    // AA is column 27; changing its format doesn't need any more rows.
    workbook.apply({ type: 'setFormat', sheet, range: range('AA1'), format: { bold: true } });
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 1000, columnCount: 27 });
    expect(workbook.format(sheet, 0, 26)).toEqual({ bold: true });

    // AB is column 28, and AB1001's bottom border is at row index 1001.
    const border = { style: 'solid', color: '#000000' } as const;
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('AB1001'),
      borders: { bottom: border },
    });
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 1001, columnCount: 28 });
    expect(workbook.borders(sheet).horizontal).toEqual([{ row: 1001, col: 27, border }]);

    // This merge needs row 1003 but its column is already present.
    const far = range('B1002', 'B1003');
    workbook.apply({ type: 'merge', sheet, range: far, how: 'all' });
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 1003, columnCount: 28 });
    expect(workbook.merges(sheet)).toEqual([far]);
  });

  test('shrinking keeps data inside and removes data wholly outside the new size', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    const outside = range('F11');
    const inside = range('B2', 'C3');
    const farMerge = range('F12', 'G13');
    const border = { style: 'solid', color: '#000000' } as const;
    setInput(workbook, 'A1', 'kept');
    setInput(workbook, 'F11', 'discarded');
    workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format: { bold: true } });
    workbook.apply({ type: 'setFormat', sheet, range: outside, format: { italic: true } });
    workbook.apply({ type: 'setBorders', sheet, range: range('A1'), borders: { top: border } });
    workbook.apply({ type: 'setBorders', sheet, range: outside, borders: { top: border } });
    workbook.apply({ type: 'merge', sheet, range: inside, how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: farMerge, how: 'all' });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 0, end: 0, width: 50 });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 5, end: 5, width: 75 });
    workbook.apply({ type: 'hideRows', sheet, start: 10, end: 10 });

    // The last kept cell is E10. F11 and F12:G13 are wholly outside.
    workbook.apply({ type: 'setSheetSize', sheet, rows: 10, columns: 5 });
    expect(workbook.layout(sheet)).toMatchObject({
      rowCount: 10,
      columnCount: 5,
      columns: [{ col: 0, width: 50 }],
      rows: [],
    });
    expect(workbook.cells(sheet)).toMatchObject([{ row: 0, col: 0, input: 'kept' }]);
    expect(workbook.formats(sheet)).toEqual([{ row: 0, col: 0, format: { bold: true } }]);
    expect(workbook.borders(sheet).horizontal).toEqual([{ row: 0, col: 0, border }]);
    expect(workbook.merges(sheet)).toEqual([inside]);

    // Re-expanding must not restore anything that was removed.
    workbook.apply({ type: 'setSheetSize', sheet, rows: 1000, columns: 26 });
    expect(inputOf(workbook, 'F11')).toBeUndefined();
    expect(workbook.formats(sheet)).toEqual([{ row: 0, col: 0, format: { bold: true } }]);
    expect(workbook.borders(sheet).horizontal).toEqual([{ row: 0, col: 0, border }]);
    expect(workbook.merges(sheet)).toEqual([inside]);
    expect(workbook.layout(sheet)).toMatchObject({ columns: [{ col: 0, width: 50 }], rows: [] });
  });

  test('setting a width or height, or hiding rows or columns, grows just enough', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    // Column index 30 is the 31st column; row index 1500 the 1501st row.
    workbook.apply({ type: 'setColumnWidth', sheet, start: 30, end: 30, width: 50 });
    expect(workbook.layout(sheet)).toMatchObject({
      rowCount: 1000,
      columnCount: 31,
      columns: [{ col: 30, width: 50 }],
    });
    workbook.apply({ type: 'setRowHeight', sheet, start: 1500, end: 1500, height: 40 });
    expect(workbook.layout(sheet)).toMatchObject({
      rowCount: 1501,
      columnCount: 31,
      rows: [{ row: 1500, height: 40 }],
    });

    // Hiding index 1600 needs 1601 rows, and hiding index 32 needs 33 columns.
    workbook.apply({ type: 'hideRows', sheet, start: 1600, end: 1600 });
    expect(workbook.layout(sheet)).toMatchObject({
      rowCount: 1601,
      columnCount: 31,
      rows: [
        { row: 1500, height: 40 },
        { row: 1600, hidden: true },
      ],
    });
    workbook.apply({ type: 'hideColumns', sheet, start: 32, end: 32 });
    expect(workbook.layout(sheet)).toMatchObject({
      rowCount: 1601,
      columnCount: 33,
      columns: [
        { col: 30, width: 50 },
        { col: 32, hidden: true },
      ],
    });
  });

  test('clearing and no-op merges past the size do not grow it', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    for (const op of [
      { type: 'setCell', sheet, row: 1999, col: 0, input: '' },
      { type: 'clearFormat', sheet, range: range('AD1', 'AD2000') },
      { type: 'setFormat', sheet, range: range('AD1'), format: { bold: null } },
      { type: 'setBorders', sheet, range: range('AB1001'), borders: { top: null } },
      { type: 'unmerge', sheet, range: range('A1', 'AD2000') },
      { type: 'merge', sheet, range: range('AD2000'), how: 'all' },
      { type: 'showRows', sheet, start: 1500, end: 1600 },
      { type: 'showColumns', sheet, start: 30, end: 40 },
    ] as const) {
      workbook.apply(op);
      expect(workbook.layout(sheet), op.type).toMatchObject({ rowCount: 1000, columnCount: 26 });
    }
    expect(workbook.merges(sheet)).toEqual([]);
  });

  test('clearing across the edge affects existing data without growing the sheet', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    const border = { style: 'solid', color: '#000000' } as const;
    const format = { bold: true, italic: true };
    workbook.apply({ type: 'setSheetSize', sheet, rows: 4, columns: 4 });
    workbook.apply({ type: 'setFormat', sheet, range: range('A3', 'B4'), format });
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('D3', 'D4'),
      borders: { right: border },
    });
    setInput(workbook, 'C3', 'kept');
    workbook.apply({ type: 'merge', sheet, range: range('C3', 'D4'), how: 'all' });
    workbook.apply({ type: 'hideRows', sheet, start: 2, end: 3 });
    workbook.apply({ type: 'hideColumns', sheet, start: 2, end: 3 });

    workbook.apply({ type: 'clearFormat', sheet, range: range('B4', 'B5') });
    workbook.apply({
      type: 'setFormat',
      sheet,
      range: range('A4', 'A5'),
      format: { italic: null },
    });
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('D4', 'D5'),
      borders: { right: null },
    });
    workbook.apply({ type: 'unmerge', sheet, range: range('D4', 'E5') });
    workbook.apply({ type: 'showRows', sheet, start: 3, end: 4 });
    workbook.apply({ type: 'showColumns', sheet, start: 3, end: 4 });

    // Row 3's formats stay; row 4 loses one attribute from A4 and all from B4.
    expect(workbook.formats(sheet)).toEqual([
      { row: 2, col: 0, format },
      { row: 2, col: 1, format },
      { row: 3, col: 0, format: { bold: true } },
    ]);
    // Only D3's right edge, at row index 2 and column edge 4, remains.
    expect(workbook.borders(sheet).vertical).toEqual([{ row: 2, col: 4, border }]);
    expect(workbook.merges(sheet)).toEqual([]);
    expect(inputOf(workbook, 'C3')).toBe('kept');
    // Row 3 and column C (both at index 2) are outside the show operations.
    expect(workbook.layout(sheet)).toMatchObject({
      rowCount: 4,
      columnCount: 4,
      rows: [{ row: 2, hidden: true }],
      columns: [{ col: 2, hidden: true }],
    });
  });

  test("freezing is at most the sheet's rows and columns", () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    // A new sheet has 26 columns: 26 can be frozen, 27 cannot.
    workbook.apply({ type: 'freeze', sheet, rows: 2, columns: 26 });
    expect(workbook.layout(sheet)).toMatchObject({ frozenRows: 2, frozenColumns: 26 });
    expect(refusedWith(() => workbook.apply({ type: 'freeze', sheet, rows: 3, columns: 27 }))).toBe(
      'out_of_bounds',
    );
    expect(workbook.layout(sheet)).toMatchObject({ frozenRows: 2, frozenColumns: 26 });
    workbook.apply({ type: 'setSheetSize', sheet, rows: 50, columns: 26 });
    expect(refusedWith(() => workbook.apply({ type: 'freeze', sheet, rows: 51, columns: 0 }))).toBe(
      'out_of_bounds',
    );
    expect(workbook.layout(sheet)).toMatchObject({ frozenRows: 2, frozenColumns: 26 });
  });

  test('shrinking cuts merges and frozen counts, and keeps the border on the new edge', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    const border = { style: 'solid', color: '#000000' } as const;
    workbook.apply({ type: 'merge', sheet, range: range('A9', 'A12'), how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: range('C10', 'C12'), how: 'all' });
    // The line below A10 (row index 10) and the one below A11 (row index 11).
    workbook.apply({ type: 'setBorders', sheet, range: range('A10'), borders: { bottom: border } });
    workbook.apply({ type: 'setBorders', sheet, range: range('A11'), borders: { bottom: border } });
    workbook.apply({ type: 'setBorders', sheet, range: range('E1'), borders: { right: border } });
    workbook.apply({ type: 'setBorders', sheet, range: range('F1'), borders: { right: border } });
    workbook.apply({ type: 'freeze', sheet, rows: 20, columns: 6 });

    workbook.apply({ type: 'setSheetSize', sheet, rows: 10, columns: 5 });
    // A9:A12 is cut to A9:A10; C10:C12 is cut to C10 alone, so it is no merge.
    expect(workbook.merges(sheet)).toEqual([range('A9', 'A10')]);
    // The bottom of row 10 is the sheet's edge now: kept. The line below row 11 is gone.
    expect(workbook.borders(sheet).horizontal).toEqual([{ row: 10, col: 0, border }]);
    // Likewise E1's right edge at column 5 survives, but F1's at column 6 does not.
    expect(workbook.borders(sheet).vertical).toEqual([{ row: 0, col: 5, border }]);
    expect(workbook.layout(sheet)).toMatchObject({ frozenRows: 10, frozenColumns: 5 });
  });

  test('includes both size limits and refuses sizes outside them without changing the sheet', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'setSheetSize', sheet, rows: 1_048_576, columns: 16_384 });
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 1_048_576, columnCount: 16_384 });
    workbook.apply({ type: 'setSheetSize', sheet, rows: 1, columns: 1 });
    const layout = workbook.layout(sheet);
    expect(layout).toMatchObject({ rowCount: 1, columnCount: 1 });

    for (const [rows, columns] of [
      [0, 5],
      [10, 0],
      [1_048_577, 5],
      [10, 16_385],
    ] as const) {
      expect(
        refusedWith(() => workbook.apply({ type: 'setSheetSize', sheet, rows, columns })),
        `${rows} by ${columns}`,
      ).toBe('out_of_bounds');
      expect(workbook.layout(sheet)).toEqual(layout);
    }
  });
});

describe('[SHEETS-MODEL-005] sheets', () => {
  test('a sheet has a colour and can be hidden, but not the last shown one', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    expect(workbook.sheets()[0]).toEqual({ id: sheet, name: 'Sheet1', color: null, hidden: false });
    workbook.apply({ type: 'setSheetColor', sheet, color: '#C8571B' });
    expect(workbook.sheets()[0]).toMatchObject({ color: '#c8571b', hidden: false });
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Two' });
    workbook.apply({ type: 'hideSheet', sheet });
    expect(workbook.sheets()[0]).toMatchObject({ color: '#c8571b', hidden: true });
    expect(refusedWith(() => workbook.apply({ type: 'hideSheet', sheet: 's2' }))).toBe(
      'last_visible_sheet',
    );
    expect(workbook.sheets().map((s) => s.hidden)).toEqual([true, false]);
    workbook.apply({ type: 'showSheet', sheet });
    expect(
      refusedWith(() => workbook.apply({ type: 'setSheetColor', sheet, color: '#gg0000' })),
    ).toBe('invalid_format');
    expect(workbook.sheets()[0]).toMatchObject({ color: '#c8571b', hidden: false });
    workbook.apply({ type: 'setSheetColor', sheet, color: null });
    expect(workbook.sheets()[0]).toMatchObject({ color: null, hidden: false });
  });

  test('cannot remove the only visible sheet, even if hidden sheets remain', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    expect(refusedWith(() => workbook.apply({ type: 'removeSheet', sheet }))).toBe(
      'last_visible_sheet',
    );
    workbook.apply({ type: 'addSheet', id: 'other', name: 'Other' });
    workbook.apply({ type: 'hideSheet', sheet: 'other' });
    const before = workbook.sheets();
    expect(refusedWith(() => workbook.apply({ type: 'removeSheet', sheet }))).toBe(
      'last_visible_sheet',
    );
    expect(workbook.sheets()).toEqual(before);
    workbook.apply({ type: 'removeSheet', sheet: 'other' });
    expect(workbook.sheets().map((s) => s.id)).toEqual([sheet]);
  });

  test('a sheet moves to a place among the others', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Two' });
    workbook.apply({ type: 'addSheet', id: 's3', name: 'Three' });
    workbook.apply({ type: 'moveSheet', sheet, to: 2 });
    expect(workbook.sheets().map((s) => s.name)).toEqual(['Two', 'Three', 'Sheet1']);
    workbook.apply({ type: 'moveSheet', sheet: 's3', to: 0 });
    expect(workbook.sheets().map((s) => s.name)).toEqual(['Three', 'Two', 'Sheet1']);
    expect(refusedWith(() => workbook.apply({ type: 'moveSheet', sheet, to: 3 }))).toBe(
      'out_of_bounds',
    );
    expect(workbook.sheets().map((s) => s.name)).toEqual(['Three', 'Two', 'Sheet1']);
  });

  test('a copy goes right after the source with the given ID and first available name', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'addSheet', id: 's2', name: 'After' });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy1' });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy2' });
    // The first copy claims the unnumbered name, so the next is 2 and goes before it.
    expect(workbook.sheets().map((s) => [s.id, s.name])).toEqual([
      [sheet, 'Sheet1'],
      ['copy2', 'Copy of Sheet1 2'],
      ['copy1', 'Copy of Sheet1'],
      ['s2', 'After'],
    ]);
  });

  test('copy names skip collisions regardless of case and fill a gap', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'addSheet', id: 'lower', name: 'copy of sheet1' });
    workbook.apply({ type: 'addSheet', id: 'upper', name: 'COPY OF SHEET1 2' });
    workbook.apply({ type: 'addSheet', id: 'four', name: 'Copy of Sheet1 4' });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy' });
    // The unnumbered name and 2 are taken, but 3 is free even with 4 present.
    expect(workbook.sheets()[1]).toEqual({
      id: 'copy',
      name: 'Copy of Sheet1 3',
      color: null,
      hidden: false,
    });
  });

  test('a copy name longer than 31 characters is cut from the end of the source name', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    const name = 'abcdefghijklmnopqrstuvwxyz01234';
    expect(name).toHaveLength(31);
    workbook.apply({ type: 'renameSheet', sheet, name });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy1' });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy2' });
    // `Copy of ` is 8 characters: 31 - 8 = 23 of the name are left, and 21 with ` 2` after.
    const [, second, third] = workbook.sheets().map((s) => s.name);
    expect(second).toBe('Copy of abcdefghijklmnopqrstu 2');
    expect(third).toBe('Copy of abcdefghijklmnopqrstuvw');
    expect(second).toHaveLength(31);
    expect(third).toHaveLength(31);
  });

  test('a cut copy name does not end with an apostrophe', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    // 20 letters, three apostrophes, and 8 digits: 31 characters.
    const name = "abcdefghijklmnopqrst'''12345678";
    expect(name).toHaveLength(31);
    workbook.apply({ type: 'renameSheet', sheet, name });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy1' });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy2' });
    // The 23-character prefix ends in three apostrophes and the 21-character prefix
    // before ` 2` ends in one. Strip all of them, retaining 20 letters for both names.
    expect(workbook.sheets().map((s) => s.name)).toEqual([
      name,
      'Copy of abcdefghijklmnopqrst 2',
      'Copy of abcdefghijklmnopqrst',
    ]);
  });

  test('a copy gets all of the source data but is shown even if its source is hidden', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'addSheet', id: 's2', name: 'After' });
    setInput(workbook, 'A1', 'hello');
    workbook.apply({ type: 'setFormat', sheet, range: range('A2'), format: { bold: true } });
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('A1'),
      borders: { top: { style: 'dotted', color: '#000000' } },
    });
    workbook.apply({ type: 'merge', sheet, range: range('B1', 'C1'), how: 'all' });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 0, end: 0, width: 50 });
    workbook.apply({ type: 'setRowHeight', sheet, start: 0, end: 0, height: 60 });
    workbook.apply({ type: 'hideColumns', sheet, start: 1, end: 1 });
    workbook.apply({ type: 'hideRows', sheet, start: 1, end: 1 });
    workbook.apply({ type: 'freeze', sheet, rows: 1, columns: 1 });
    workbook.apply({ type: 'setSheetSize', sheet, rows: 20, columns: 4 });
    workbook.apply({ type: 'setSheetColor', sheet, color: '#2b62c8' });
    workbook.apply({ type: 'hideSheet', sheet });

    const source = {
      cells: workbook.cells(sheet),
      formats: workbook.formats(sheet),
      borders: workbook.borders(sheet),
      merges: workbook.merges(sheet),
      layout: workbook.layout(sheet),
    };
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy' });
    for (const id of [sheet, 'copy']) {
      expect(workbook.cells(id)).toEqual(source.cells);
      expect(workbook.formats(id)).toEqual(source.formats);
      expect(workbook.borders(id)).toEqual(source.borders);
      expect(workbook.merges(id)).toEqual(source.merges);
      expect(workbook.layout(id)).toEqual(source.layout);
    }
    expect(workbook.sheets().find((s) => s.id === 'copy')).toMatchObject({
      color: '#2b62c8',
      hidden: false,
    });
    expect(workbook.sheets().find((s) => s.id === sheet)).toMatchObject({ hidden: true });
  });
});

describe('[SHEETS-MODEL-006] kept', () => {
  test('everything comes back the same from the file', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A1', 'x');
    workbook.apply({
      type: 'setFormat',
      sheet,
      range: range('A1', 'B2'),
      format: { bold: true, numberFormat: { kind: 'percent' }, rotation: 'vertical' },
    });
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('A1'),
      borders: { top: { style: 'dashed', color: '#ff0000' } },
    });
    workbook.apply({ type: 'merge', sheet, range: range('C1', 'D2'), how: 'all' });
    workbook.apply({ type: 'setRowHeight', sheet, start: 3, end: 3, height: 60 });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 3, end: 3, width: 120 });
    workbook.apply({ type: 'hideRows', sheet, start: 6, end: 6 });
    workbook.apply({ type: 'hideColumns', sheet, start: 6, end: 6 });
    workbook.apply({ type: 'freeze', sheet, rows: 2, columns: 1 });
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Two' });
    setInput(workbook, 'B3', 'other sheet', 's2');
    workbook.apply({ type: 'setSheetSize', sheet: 's2', rows: 15, columns: 40 });
    workbook.apply({ type: 'setSheetColor', sheet: 's2', color: '#123456' });
    workbook.apply({ type: 'hideSheet', sheet: 's2' });
    workbook.apply({ type: 'moveSheet', sheet: 's2', to: 0 });

    using opened = Workbook.fromJson(workbook.toJson());
    // Compare workbook state, including the sheet order, rather than JSON bytes.
    expect(opened.sheets()).toEqual(workbook.sheets());
    for (const id of [sheet, 's2']) {
      expect(opened.cells(id)).toEqual(workbook.cells(id));
      expect(opened.formats(id)).toEqual(workbook.formats(id));
      expect(opened.borders(id)).toEqual(workbook.borders(id));
      expect(opened.merges(id)).toEqual(workbook.merges(id));
      expect(opened.layout(id)).toEqual(workbook.layout(id));
    }
  });

  test('newly written files have a new version', () => {
    using workbook = Workbook.create();
    // This change wrote version 2; links, comments, filters, tables and charts made it 3, chart options 4,
    // date conditions counted from today 5, and Home formatting and annotations 6, Insert objects 7, Layout and Formula settings 8, Data rules and outlines 9, Excel rules, scoped names and fitted pages 10, relative names 11, print titles, headers and footers 12, turned drawings, pivot value options and table slicers 13, and sheet components 14.
    expect(JSON.parse(workbook.toJson())).toMatchObject({
      format: 'usual-office/workbook',
      version: 14,
    });
  });

  test('a file of the version before opens, with nothing of this set', () => {
    const v1 = readFileSync(
      new URL('../../crates/core/tests/fixtures/v1.json', import.meta.url),
      'utf8',
    );
    using opened = Workbook.fromJson(v1);
    expect(opened.sheets()).toEqual([
      { id: 'sheet-1', name: 'Budget', color: null, hidden: false },
      { id: 'b2c3', name: 'Notes', color: null, hidden: false },
    ]);
    for (const id of ['sheet-1', 'b2c3']) {
      expect(opened.formats(id)).toEqual([]);
      expect(opened.borders(id)).toEqual({ horizontal: [], vertical: [] });
      expect(opened.merges(id)).toEqual([]);
      expect(opened.layout(id)).toEqual({
        rowCount: 1000,
        columnCount: 26,
        columns: [],
        rows: [],
        frozenRows: 0,
        frozenColumns: 0,
      });
    }
    expect(inputOf(opened, 'B2', 'sheet-1')).toBe('1200');
    expect(inputOf(opened, 'C5', 'b2c3')).toBe('=A1 stays text');
  });

  test('a v1 file retains inputs beyond the new default size', () => {
    // This is the original writer's output for a workbook with one input at AC1003.
    const v1 =
      '{"format":"usual-office/workbook","version":1,"sheets":[{"id":"sheet-1","name":"Sheet1","cells":[{"row":1002,"col":28,"input":"from v1"}]}]}';
    using opened = Workbook.fromJson(v1);
    expect(inputOf(opened, 'AC1003')).toBe('from v1');
    const { rowCount, columnCount } = opened.layout(first(opened));
    // AC1003 needs at least 1003 rows and 29 columns, regardless of any unused space.
    expect(rowCount).toBeGreaterThanOrEqual(1003);
    expect(columnCount).toBeGreaterThanOrEqual(29);
  });
});
