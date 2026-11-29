import { Workbook } from '@usual-office/core';
import { expect, test } from 'vitest';

import { CellFormats, SHEET_ROWS } from '../sheetData.ts';
import { columnColors, columnValues } from './filterValues.ts';

test('a filter over a whole column lists its values and (Blanks), by its cells', () => {
  using workbook = Workbook.create();
  const sheet = workbook.sheets()[0]?.id ?? '';
  ['Head', 'x', 'y', '', 'x'].forEach((input, row) => {
    if (input !== '') workbook.apply({ type: 'setCell', sheet, row, col: 0, input });
  });
  const column = { startRow: 0, startCol: 0, endRow: SHEET_ROWS - 1, endCol: 0 };
  workbook.apply({ type: 'setFilter', sheet, range: column });
  workbook.apply({
    type: 'setFilterCriteria',
    sheet,
    column: 0,
    criteria: { hiddenValues: ['y'] },
  });
  workbook.apply({
    type: 'setFormat',
    sheet,
    range: { ...column, startRow: 1, endRow: 2 },
    format: { fillColor: '#FF0000' },
  });
  const filter = workbook.filter(sheet);
  if (filter === null) throw new Error('No filter');
  const formats = new CellFormats(workbook.formatRegions(sheet));
  const values = columnValues(workbook, sheet, filter, 0, workbook.cells(sheet), formats);
  expect(values.map(({ text, shown }) => [text, shown])).toEqual([
    ['x', true],
    ['y', false],
    ['', true],
  ]);
  expect(columnColors(filter, 0, formats, 'fill')).toEqual({ colors: ['#ff0000'], none: true });
});
