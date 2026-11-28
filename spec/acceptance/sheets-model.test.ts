// The acceptance tests of spec/sheets/model.md, through the engine. They use what the engine
// does not have yet (formats, borders, merges, layout): until it does, they do not compile.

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

function at(address: string) {
  return fromA1(address);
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

    expect(workbook.format(sheet, at('A1').row, at('A1').col)).toEqual({
      bold: true,
      fontSize: 14,
      textColor: '#1e6b45',
    });
    expect(workbook.format(sheet, at('B2').row, at('B2').col)).toEqual({
      bold: true,
      fontSize: 14,
      textColor: '#1e6b45',
      italic: true,
    });
    expect(workbook.format(sheet, at('C3').row, at('C3').col)).toEqual({});
    // Four cells have attributes set, in row and then column order.
    expect(workbook.formats(sheet).map((f) => [f.row, f.col])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]);
  });

  test('every attribute can be set, and null unsets one', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    const format = {
      numberFormat: { kind: 'custom', pattern: '#,##0.00' },
      fontFamily: 'Inter',
      fontSize: 10,
      bold: true,
      italic: false,
      strikethrough: true,
      underline: true,
      textColor: '#000000',
      fillColor: '#ffeeaa',
      horizontalAlign: 'center',
      verticalAlign: 'top',
      wrap: 'clip',
      rotation: 45,
    } as const;
    workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format });
    expect(workbook.format(sheet, 0, 0)).toEqual(format);

    workbook.apply({
      type: 'setFormat',
      sheet,
      range: range('A1'),
      format: { rotation: 'vertical' },
    });
    expect(workbook.format(sheet, 0, 0).rotation).toBe('vertical');

    workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format: { bold: null } });
    expect(workbook.format(sheet, 0, 0)).not.toHaveProperty('bold');
  });

  test('clearFormat unsets everything; inputs and formats do not touch each other', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A1', 'hello');
    workbook.apply({ type: 'setFormat', sheet, range: range('A1', 'A2'), format: { bold: true } });
    setInput(workbook, 'A1', 'changed');
    expect(workbook.format(sheet, 0, 0)).toEqual({ bold: true });
    // A2 has no input, and keeps its format.
    expect(workbook.format(sheet, 1, 0)).toEqual({ bold: true });

    workbook.apply({ type: 'clearFormat', sheet, range: range('A1', 'A2') });
    expect(workbook.formats(sheet)).toEqual([]);
    expect(inputOf(workbook, 'A1')).toBe('changed');
  });

  test('values out of their bounds are refused, and change nothing', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    for (const format of [
      { fontSize: 0 },
      { fontSize: 401 },
      { textColor: 'red' },
      { fillColor: '#FFF' },
      { rotation: 100 },
    ]) {
      expect(
        refusedWith(() =>
          workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format } as never),
        ),
        JSON.stringify(format),
      ).toBe('invalid_format');
    }
    expect(workbook.formats(sheet)).toEqual([]);
    expect(
      refusedWith(() =>
        workbook.apply({
          type: 'setFormat',
          sheet,
          range: { startRow: 0, startCol: 0, endRow: 1_048_576, endCol: 0 },
          format: { bold: true },
        }),
      ),
    ).toBe('out_of_bounds');
  });
});

describe('[SHEETS-MODEL-002] borders', () => {
  const thin = { style: 'solid', color: '#000000' } as const;
  const thick = { style: 'solidThick', color: '#1e6b45' } as const;

  test('outer and inner lines of a range are the lines between its cells', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    // B2:C3, all of its lines.
    workbook.apply({
      type: 'setBorders',
      sheet,
      range: range('B2', 'C3'),
      borders: {
        top: thin,
        bottom: thin,
        left: thin,
        right: thin,
        innerHorizontal: thin,
        innerVertical: thin,
      },
    });
    const { horizontal, vertical } = workbook.borders(sheet);
    // Horizontal lines: above rows 2, 3 and 4 (row indexes 1, 2, 3), in columns B and C (1, 2).
    expect(horizontal.map((l) => [l.row, l.col])).toEqual([
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
      [3, 1],
      [3, 2],
    ]);
    // Vertical lines: left of columns B, C and D (1, 2, 3), in rows 2 and 3 (1, 2).
    expect(vertical.map((l) => [l.row, l.col])).toEqual([
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 1],
      [2, 2],
      [2, 3],
    ]);
    expect(horizontal.every((l) => l.border.style === 'solid')).toBe(true);
  });

  test('the bottom of A1 and the top of A2 are one line; null takes a border off', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'setBorders', sheet, range: range('A1'), borders: { bottom: thin } });
    workbook.apply({ type: 'setBorders', sheet, range: range('A2'), borders: { top: thick } });
    expect(workbook.borders(sheet).horizontal).toEqual([{ row: 1, col: 0, border: thick }]);

    workbook.apply({ type: 'setBorders', sheet, range: range('A2'), borders: { top: null } });
    expect(workbook.borders(sheet).horizontal).toEqual([]);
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
    setInput(workbook, 'B2', 'removed');
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'B2'), how: 'all' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'B2')]);
    expect(inputOf(workbook, 'A1')).toBe('kept');
    expect(inputOf(workbook, 'B2')).toBeUndefined();
    expect(refusedWith(() => setInput(workbook, 'B1', 'x'))).toBe('invalid_merge');
  });

  test('merging horizontally or vertically makes one merge per row or column', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'C2'), how: 'horizontally' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'C1'), range('A2', 'C2')]);
    workbook.apply({ type: 'unmerge', sheet, range: range('A1', 'C2') });
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'C2'), how: 'vertically' });
    expect(workbook.merges(sheet)).toEqual([
      range('A1', 'A2'),
      range('B1', 'B2'),
      range('C1', 'C2'),
    ]);
  });

  test('a merge partly over another is refused; one over others whole replaces them', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'merge', sheet, range: range('B2', 'C3'), how: 'all' });
    expect(
      refusedWith(() =>
        workbook.apply({ type: 'merge', sheet, range: range('A1', 'B2'), how: 'all' }),
      ),
    ).toBe('invalid_merge');
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'D4'), how: 'all' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'D4')]);
    workbook.apply({ type: 'merge', sheet, range: range('F6'), how: 'all' });
    expect(workbook.merges(sheet)).toEqual([range('A1', 'D4')]);
  });

  test('unmerging undoes every merge the range touches', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    setInput(workbook, 'A1', 'top-left');
    workbook.apply({ type: 'merge', sheet, range: range('A1', 'B2'), how: 'all' });
    workbook.apply({ type: 'merge', sheet, range: range('D1', 'E1'), how: 'all' });
    workbook.apply({ type: 'unmerge', sheet, range: range('B2') });
    expect(workbook.merges(sheet)).toEqual([range('D1', 'E1')]);
    expect(inputOf(workbook, 'A1')).toBe('top-left');
  });
});

describe('[SHEETS-MODEL-004] rows and columns', () => {
  test('widths, heights, hidden ones and frozen ones are what is set', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    expect(workbook.layout(sheet)).toEqual({
      columns: [],
      rows: [],
      frozenRows: 0,
      frozenColumns: 0,
    });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 1, end: 2, width: 150 });
    workbook.apply({ type: 'setRowHeight', sheet, start: 0, end: 0, height: 40 });
    workbook.apply({ type: 'hideColumns', sheet, start: 2, end: 3 });
    workbook.apply({ type: 'hideRows', sheet, start: 5, end: 5 });
    workbook.apply({ type: 'freeze', sheet, rows: 1, columns: 2 });
    expect(workbook.layout(sheet)).toEqual({
      columns: [
        { col: 1, width: 150 },
        { col: 2, width: 150, hidden: true },
        { col: 3, hidden: true },
      ],
      rows: [
        { row: 0, height: 40 },
        { row: 5, hidden: true },
      ],
      frozenRows: 1,
      frozenColumns: 2,
    });

    workbook.apply({ type: 'showColumns', sheet, start: 0, end: 10 });
    workbook.apply({ type: 'showRows', sheet, start: 5, end: 5 });
    workbook.apply({ type: 'freeze', sheet, rows: 0, columns: 0 });
    expect(workbook.layout(sheet)).toEqual({
      columns: [
        { col: 1, width: 150 },
        { col: 2, width: 150 },
      ],
      rows: [{ row: 0, height: 40 }],
      frozenRows: 0,
      frozenColumns: 0,
    });
  });

  test('sizes and freezing out of their bounds are refused', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    expect(
      refusedWith(() =>
        workbook.apply({ type: 'setColumnWidth', sheet, start: 0, end: 0, width: 1 }),
      ),
    ).toBe('out_of_bounds');
    expect(
      refusedWith(() =>
        workbook.apply({ type: 'setRowHeight', sheet, start: 0, end: 0, height: 2001 }),
      ),
    ).toBe('out_of_bounds');
    expect(
      refusedWith(() => workbook.apply({ type: 'freeze', sheet, rows: 101, columns: 0 })),
    ).toBe('out_of_bounds');
  });
});

describe('[SHEETS-MODEL-005] sheets', () => {
  test('a sheet has a colour and can be hidden, but not the last shown one', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    expect(workbook.sheets()[0]).toEqual({ id: sheet, name: 'Sheet1', color: null, hidden: false });
    workbook.apply({ type: 'setSheetColor', sheet, color: '#c8571b' });
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Two' });
    workbook.apply({ type: 'hideSheet', sheet });
    expect(workbook.sheets()[0]).toMatchObject({ color: '#c8571b', hidden: true });
    expect(refusedWith(() => workbook.apply({ type: 'hideSheet', sheet: 's2' }))).toBe(
      'last_visible_sheet',
    );
    workbook.apply({ type: 'showSheet', sheet });
    workbook.apply({ type: 'setSheetColor', sheet, color: null });
    expect(workbook.sheets()[0]).toMatchObject({ color: null, hidden: false });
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
  });

  test('a copy is right after it, named Copy of, with everything the sheet has', () => {
    using workbook = Workbook.create();
    const sheet = first(workbook);
    workbook.apply({ type: 'addSheet', id: 's2', name: 'After' });
    setInput(workbook, 'A1', 'hello');
    workbook.apply({ type: 'setFormat', sheet, range: range('A1'), format: { bold: true } });
    workbook.apply({ type: 'merge', sheet, range: range('B1', 'C1'), how: 'all' });
    workbook.apply({ type: 'setColumnWidth', sheet, start: 0, end: 0, width: 50 });
    workbook.apply({ type: 'setSheetColor', sheet, color: '#2b62c8' });

    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy1' });
    workbook.apply({ type: 'duplicateSheet', sheet, id: 'copy2' });
    // Each copy goes right after the sheet: the second copy ends up before the first.
    expect(workbook.sheets().map((s) => s.name)).toEqual([
      'Sheet1',
      'Copy of Sheet1 2',
      'Copy of Sheet1',
      'After',
    ]);
    expect(inputOf(workbook, 'A1', 'copy1')).toBe('hello');
    expect(workbook.format('copy1', 0, 0)).toEqual({ bold: true });
    expect(workbook.merges('copy1')).toEqual([range('B1', 'C1')]);
    expect(workbook.layout('copy1').columns).toEqual([{ col: 0, width: 50 }]);
    expect(workbook.sheets().find((s) => s.id === 'copy1')).toMatchObject({
      color: '#2b62c8',
      hidden: false,
    });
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
    workbook.apply({ type: 'hideColumns', sheet, start: 6, end: 6 });
    workbook.apply({ type: 'freeze', sheet, rows: 2, columns: 1 });
    workbook.apply({ type: 'addSheet', id: 's2', name: 'Two' });
    workbook.apply({ type: 'setSheetColor', sheet: 's2', color: '#123456' });
    workbook.apply({ type: 'hideSheet', sheet: 's2' });

    using opened = Workbook.fromJson(workbook.toJson());
    expect(opened.formats(sheet)).toEqual(workbook.formats(sheet));
    expect(opened.borders(sheet)).toEqual(workbook.borders(sheet));
    expect(opened.merges(sheet)).toEqual(workbook.merges(sheet));
    expect(opened.layout(sheet)).toEqual(workbook.layout(sheet));
    expect(opened.sheets()).toEqual(workbook.sheets());
    expect(opened.toJson()).toBe(workbook.toJson());
  });

  test('a file of the version before opens, with nothing of this set', () => {
    const v1 = JSON.stringify({
      format: 'usual-office/workbook',
      version: 1,
      sheets: [{ id: 'sheet-1', name: 'Budget', cells: [{ row: 0, col: 0, input: '12' }] }],
    });
    using opened = Workbook.fromJson(v1);
    expect(opened.sheets()).toEqual([
      { id: 'sheet-1', name: 'Budget', color: null, hidden: false },
    ]);
    expect(opened.formats('sheet-1')).toEqual([]);
    expect(opened.merges('sheet-1')).toEqual([]);
    expect(opened.layout('sheet-1')).toEqual({
      columns: [],
      rows: [],
      frozenRows: 0,
      frozenColumns: 0,
    });
    expect(inputOf(opened, 'A1', 'sheet-1')).toBe('12');
  });
});
