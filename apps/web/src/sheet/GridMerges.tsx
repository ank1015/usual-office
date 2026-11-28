// Merged cells, drawn over the grid: each as one cell with its top-left's content and format,
// and no lines inside. The grid leaves out the cells a merge covers.

import { type CellFormat, type CellView, type Range, toA1, type Value } from '@usual-office/core';

import { cellLook, TEXT_PADDING } from './cellStyle.ts';
import type { GridAxis } from './gridGeometry.ts';
import { mergesIn, type Selection } from './gridSelection.ts';
import './cellFormat.css';

/**
 * Where a part of the grid is drawn: the rows and columns rendered (`window`), and where on the
 * grid's stage the sheet's top-left corner would be (`left`, `top`), scrolled.
 */
export type GridPlacement = {
  rows: GridAxis;
  cols: GridAxis;
  window: Range;
  left: number;
  top: number;
};

/** A range's box on the stage. */
export function rangeBox({ rows, cols, left, top }: GridPlacement, range: Range) {
  const x = cols.offset(range.startCol);
  const y = rows.offset(range.startRow);
  return {
    left: left + x,
    top: top + y,
    width: cols.offset(range.endCol + 1) - x,
    height: rows.offset(range.endRow + 1) - y,
  };
}

type Props = GridPlacement & {
  merges: Range[];
  selection: Selection;
  editing: string | undefined;
  cellAt: (row: number, col: number) => CellView | undefined;
  formatAt: (row: number, col: number) => CellFormat | undefined;
  display: (value: Value) => string;
};

export function GridMerges({
  merges,
  selection,
  editing,
  cellAt,
  formatAt,
  display,
  ...at
}: Props) {
  const { active, prior, last } = selection;
  const ranges = [...prior, last];
  return mergesIn(merges, at.window).map((merge) => {
    const { startRow: row, startCol: col } = merge;
    const value = cellAt(row, col)?.value;
    const isActive = row === active.row && col === active.col;
    const shown = isActive && editing !== undefined;
    const text = shown ? editing : value === undefined ? undefined : display(value);
    const look = cellLook(formatAt(row, col), value, text);
    const kind = value?.type === 'error' ? 'formula-error' : (value?.type ?? '');
    let selected = false;
    let edges = '';
    for (const range of ranges) {
      if (range.startRow > merge.endRow || range.endRow < merge.startRow) continue;
      if (range.startCol > merge.endCol || range.endCol < merge.startCol) continue;
      selected = true;
      if (merge.startRow === range.startRow) edges += ' edge-top';
      if (merge.endRow === range.endRow) edges += ' edge-bottom';
      if (merge.startCol === range.startCol) edges += ' edge-left';
      if (merge.endCol === range.endCol) edges += ' edge-right';
    }
    const box = rangeBox(at, merge);
    return (
      <div key={`${row}:${col}`} role="row" aria-rowindex={row + 2} className="grid-merge-row">
        <div
          role="gridcell"
          aria-colindex={col + 2}
          aria-label={toA1(row, col)}
          aria-selected={selected}
          aria-rowspan={merge.endRow - row + 1}
          aria-colspan={merge.endCol - col + 1}
          className={`grid-cell grid-merged ${shown ? 'editing' : kind}${isActive ? ' active-cell' : ''}${edges}`}
          style={{ ...look.box, ...box }}
        >
          {text ? (
            <span
              style={{ ...look.text, paddingInline: Math.min(TEXT_PADDING, (box.width - 1) / 2) }}
            >
              {text}
            </span>
          ) : null}
        </div>
      </div>
    );
  });
}
