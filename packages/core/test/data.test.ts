import { expect, test } from 'vitest';

import { Workbook, type Range } from '../src/index.ts';

const sheet = 'sheet-1';
function area(startRow: number, startCol: number, endRow: number, endCol: number): Range {
  return { startRow, startCol, endRow, endCol };
}
function write(book: Workbook, row: number, col: number, input: string) {
  book.apply({ type: 'setCell', sheet, row, col, input });
}

test('the WASM split preview returns literal fields and applies them safely', () => {
  using book = Workbook.create();
  write(book, 0, 0, 'City,"=1+2",,"a""b";10');
  const delimiters = [{ type: 'comma' }, { type: 'semicolon' }] as const;
  const preview = book.splitTextPreview(sheet, area(0, 0, 0, 0), [...delimiters]);
  expect(preview.conflict).toBeNull();
  expect(preview.writes.map(({ text }) => text)).toEqual(['City', '=1+2', '', 'a"b', '10']);
  book.apply({
    type: 'splitTextToColumns',
    sheet,
    range: area(0, 0, 0, 0),
    delimiters: [...delimiters],
    overwrite: false,
  });
  expect(book.cells(sheet).map(({ display }) => display)).toEqual(['City', '=1+2', 'a"b', '10']);
});

test('Flash Fill learns a lower-case join from multiple source columns', () => {
  using book = Workbook.create();
  for (const [row, first, last, output] of [
    [0, 'Ada', 'Lovelace', 'ada.lovelace@example.com'],
    [1, 'Grace', 'Hopper', 'grace.hopper@example.com'],
    [2, 'Katherine', 'Johnson', ''],
  ] as const) {
    write(book, row, 0, first);
    write(book, row, 1, last);
    if (output) write(book, row, 2, output);
  }
  expect(book.flashFillPreview(sheet, area(0, 0, 2, 1), 2)).toEqual([
    { at: { row: 2, col: 2 }, text: 'katherine.johnson@example.com' },
  ]);
});

test('a warning returns its saved alert and allows typing the value', () => {
  using book = Workbook.create();
  book.apply({
    type: 'setDataValidation',
    sheet,
    range: area(0, 0, 0, 0),
    rule: {
      criteria: { type: 'list', source: { type: 'values', values: ['East', 'West'] } },
      ignoreBlank: true,
      errorAlert: { style: 'warning', message: { title: 'Region' } },
    },
  });
  expect(book.dataValidation(sheet, { row: 0, col: 0 })?.criteria.type).toBe('list');
  expect(book.validateCellInput(sheet, { row: 0, col: 0 }, 'South')).toMatchObject({
    valid: false,
    alert: { style: 'warning', message: { title: 'Region' } },
  });
  write(book, 0, 0, 'South');
  expect(book.cells(sheet)[0]?.display).toBe('South');
});

test('custom sort uses direct and conditional fill colors before value ties', () => {
  using book = Workbook.create();
  ['Z', 'B', 'A'].forEach((text, row) => write(book, row, 0, text));
  book.apply({
    type: 'setFormat',
    sheet,
    range: area(0, 0, 1, 0),
    format: { fillColor: '#FF0000' },
  });
  book.apply({
    type: 'setConditionalRule',
    sheet,
    rule: {
      id: 'fill',
      ranges: [area(1, 0, 1, 0)],
      effect: {
        type: 'condition',
        condition: { type: 'customFormula', formula: '=TRUE' },
        format: { fillColor: '#ff0000' },
      },
    },
  });
  book.apply({
    type: 'sortData',
    sheet,
    range: area(0, 0, 2, 0),
    options: {
      axis: 'rows',
      keys: [
        { index: 0, order: { type: 'cellColor', color: '#ff0000', first: true } },
        { index: 0, order: { type: 'values', ascending: true } },
      ],
    },
  });
  expect(book.cells(sheet).map(({ display }) => display)).toEqual(['B', 'Z', 'A']);
});

test('opening an outer group preserves its collapsed child when rows move', () => {
  using book = Workbook.create();
  for (const [id, start, end] of [
    ['outer', 1, 8],
    ['inner', 3, 5],
  ] as const) {
    book.apply({
      type: 'addOutlineGroup',
      sheet,
      group: { id, start, end, axis: 'rows', collapsed: true },
    });
  }
  book.apply({ type: 'insertRows', sheet, at: 0, count: 2 });
  book.apply({ type: 'setOutlineCollapsed', sheet, id: 'outer', collapsed: false });
  expect(
    book
      .layout(sheet)
      .rows.filter(({ hidden }) => hidden)
      .map(({ row }) => row),
  ).toEqual([5, 6, 7]);
});
