// Insert chart: a chart of the selected data, as Sheets guesses it, placed beside the data, then
// selected with the chart editor open.

import type { ChartSpec } from '@usual-office/core';

import type { Editor } from '../editor.tsx';
import { editChart } from './chartStore.ts';
import { dataRange, newChartSpec, type SheetCells } from './data.ts';

/** Sheets' size for a new chart. */
export const NEW_CHART = { width: 600, height: 371 };

export function sheetCells(editor: Editor): SheetCells {
  const { sheet, view } = editor;
  return {
    sheet,
    cells: view.cells,
    rowCount: view.layout.rowCount,
    columnCount: view.layout.columnCount,
    numberFormat: (row, col) => view.formats.get(`${row}:${col}`)?.numberFormat,
  };
}

export function insertChart(editor: Editor) {
  const data = sheetCells(editor);
  const range = dataRange(editor.selection.last, data);
  const spec: ChartSpec =
    range === undefined ? { kind: 'column', series: [] } : newChartSpec(range, data);
  const at = range ?? editor.selection.last;
  const id = crypto.randomUUID();
  const applied = editor.apply({
    type: 'addChart',
    sheet: editor.sheet,
    id,
    spec,
    anchor: {
      row: at.startRow,
      col: Math.min(at.endCol + 1, data.columnCount - 1),
      dx: 16,
      dy: 0,
    },
    ...NEW_CHART,
  });
  if (applied) editChart(id);
}
