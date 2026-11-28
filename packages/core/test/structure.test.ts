import { describe, expect, test } from 'vitest';

import { CoreError, translateFormula, Workbook } from '../src/index.ts';

describe('structural operations through the wasm engine', () => {
  test('insert and delete rows, columns and cells, rewriting formulas', () => {
    using workbook = Workbook.create();
    const sheet = 'sheet-1';
    workbook.apply({ type: 'setCell', sheet, row: 1, col: 0, input: '2' });
    workbook.apply({ type: 'setCell', sheet, row: 0, col: 1, input: '=A2*10' });

    workbook.apply({ type: 'insertRows', sheet, at: 0, count: 2 });
    expect(workbook.cells(sheet)).toEqual([
      { row: 2, col: 1, input: '=A4*10', value: { type: 'number', value: 20 }, display: '20' },
      { row: 3, col: 0, input: '2', value: { type: 'number', value: 2 }, display: '2' },
    ]);
    expect(workbook.layout(sheet).rowCount).toBe(1002);

    workbook.apply({ type: 'insertColumns', sheet, at: 0, count: 1 });
    expect(workbook.cells(sheet)[0]?.input).toBe('=B4*10');

    workbook.apply({
      type: 'insertCells',
      sheet,
      range: { startRow: 0, startCol: 1, endRow: 0, endCol: 1 },
      shift: 'down',
    });
    expect(workbook.cells(sheet).map((c) => c.input)).toEqual(['=B5*10', '2']);

    workbook.apply({
      type: 'deleteCells',
      sheet,
      range: { startRow: 4, startCol: 1, endRow: 4, endCol: 1 },
      shift: 'left',
    });
    expect(workbook.cells(sheet)).toEqual([
      {
        row: 2,
        col: 2,
        input: '=#REF!*10',
        value: { type: 'error', value: '#REF!' },
        display: '#REF!',
      },
    ]);

    workbook.apply({ type: 'deleteColumns', sheet, start: 0, end: 1 });
    workbook.apply({ type: 'deleteRows', sheet, start: 0, end: 1 });
    expect(workbook.cells(sheet)).toMatchObject([{ row: 0, col: 0, input: '=#REF!*10' }]);
    expect(workbook.layout(sheet)).toMatchObject({ rowCount: 1000, columnCount: 25 });
  });

  test('refuses a deletion past the sheet with a CoreError', () => {
    using workbook = Workbook.create();
    let error: unknown;
    try {
      workbook.apply({ type: 'deleteRows', sheet: 'sheet-1', start: 0, end: 1000 });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(CoreError);
    expect((error as CoreError).code).toBe('out_of_bounds');
  });
});

describe('translateFormula', () => {
  test('moves relative references and keeps fixed ones', () => {
    expect(translateFormula('=A1+$B$2+C$3+$D4', 1, 1)).toBe('=B2+$B$2+D$3+$D5');
    expect(translateFormula('=SUM(A1:B2)', 2, 0)).toBe('=SUM(A3:B4)');
    expect(translateFormula("='My sheet'!A1", 0, 2)).toBe("='My sheet'!C1");
  });

  test('gives #REF! for a reference moved off the sheet', () => {
    expect(translateFormula('=A1+B1', 0, -1)).toBe('=#REF!+A1');
    expect(translateFormula('=SUM(A1:A3)', -1, 0)).toBe('=SUM(#REF!)');
  });

  test('leaves other inputs alone', () => {
    expect(translateFormula('A1', 3, 3)).toBe('A1');
    expect(translateFormula("'=A1", 3, 3)).toBe("'=A1");
    expect(translateFormula('', 1, 1)).toBe('');
  });
});
