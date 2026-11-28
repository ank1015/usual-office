// Insert chart: a chart of the selected data, as Sheets guesses it, placed beside the data, then
// selected with the chart editor open.

import type { ChartPreset, ChartSpec } from '@usual-office/core';

import type { Editor } from '../editor.tsx';
import { editChart, revealChart } from './chartStore.ts';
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

export function insertChart(editor: Editor, preset?: ChartPreset) {
  const data = sheetCells(editor);
  const range = dataRange(editor.selection.last, data);
  const base: ChartSpec =
    range === undefined ? { kind: 'column', series: [] } : newChartSpec(range, data);
  const spec: ChartSpec =
    preset === undefined
      ? base
      : {
          ...base,
          kind: preset.kind,
          stacking: preset.stacking,
          insertOptions: preset.options,
          series: base.series.map((series, index) => {
            const kind = preset.seriesKinds[index];
            return {
              ...series,
              ...(kind === undefined ? {} : { kind }),
              ...(preset.secondaryAxis && index > 0 ? { axis: 'right' as const } : {}),
            };
          }),
        };
  const at = range ?? editor.selection.last;
  const id = crypto.randomUUID();
  // Beside the data's top right, but not in frozen rows or columns: a chart there would stay
  // put over the scrolling cells.
  const { frozenRows, frozenColumns } = editor.view.layout;
  const row = Math.min(Math.max(at.startRow, frozenRows), data.rowCount - 1);
  const col = Math.min(Math.max(at.endCol + 1, frozenColumns), data.columnCount - 1);
  const applied = editor.apply({
    type: 'addChart',
    sheet: editor.sheet,
    id,
    spec,
    anchor: { row, col, dx: 16, dy: 0 },
    ...NEW_CHART,
  });
  if (!applied) return;
  revealChart(id);
  editChart(id);
}
