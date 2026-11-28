import { type CellFormat, type CellView, type Range, toA1 } from '@usual-office/core';
import { useState } from 'react';

import { cellLook } from './cellStyle.ts';
import { ADD_ROWS_HEIGHT, COLUMN_HEADER, type GridAxis, ROW_HEADER } from './gridGeometry.ts';
import { contains, type Selection } from './gridSelection.ts';
import type { useGridViewport } from './useGridViewport.ts';

const MAX_ROWS = 1_048_576;
const MAX_ROWS_TO_ADD = 100_000;

type Props = {
  rows: GridAxis;
  cols: GridAxis;
  viewport: ReturnType<typeof useGridViewport>;
  selection: Selection;
  cellAt: (row: number, col: number) => CellView | undefined;
  formatAt: (row: number, col: number) => CellFormat | undefined;
  nextInputColumn: (row: number, col: number) => number | undefined;
  editing: string | undefined;
  onSelectAll: () => void;
  onAppendRows: (rows: number) => void;
};

/** A cell's value as its number format shows it, worked out by the engine. */
function display(cell: CellView): string {
  return cell.display;
}

function selectionStyle(ranges: Range[], row: number, col: number) {
  let selected = false;
  let top = false;
  let bottom = false;
  let left = false;
  let right = false;
  for (const range of ranges) {
    if (!contains(range, row, col)) continue;
    selected = true;
    top ||= row === range.startRow;
    bottom ||= row === range.endRow;
    left ||= col === range.startCol;
    right ||= col === range.endCol;
  }
  return {
    selected,
    edges: `${top ? ' edge-top' : ''}${bottom ? ' edge-bottom' : ''}${left ? ' edge-left' : ''}${right ? ' edge-right' : ''}`,
  };
}

/** Positions the window of real-sized cells inside the grid's scroll extent. */
export function GridWindow({
  rows,
  cols,
  viewport,
  selection,
  cellAt,
  formatAt,
  nextInputColumn,
  editing,
  onSelectAll,
  onAppendRows,
}: Props) {
  const [addCount, setAddCount] = useState('1000');
  const { active, prior, last } = selection;
  const ranges = [...prior, last];
  const { x, y } = viewport.view;
  const renderedRows = rows.window(y.logical, Math.max(0, y.size - COLUMN_HEADER));
  const renderedCols = cols.window(x.logical, Math.max(0, x.size - ROW_HEADER)).map((item) => ({
    ...item,
    left: ROW_HEADER + item.offset + x.native - x.logical,
    label: toA1(0, item.index).slice(0, -1),
  }));
  const addTop = COLUMN_HEADER + rows.total + y.native - y.logical;
  const count = /^\d+$/.test(addCount) ? Number(addCount) : 0;
  const addRows =
    count >= 1 && count <= MAX_ROWS_TO_ADD ? Math.min(count, MAX_ROWS - rows.count) : 0;

  function labelWidth(row: number, col: number, offset: number) {
    let stop = nextInputColumn(row, col) ?? cols.count;
    if (row === active.row && col < active.col && editing !== undefined) {
      stop = Math.min(stop, active.col);
    }
    return cols.offset(stop) - offset - 1;
  }

  return (
    <div
      className="grid-stage"
      style={{ width: viewport.stageWidth, height: viewport.stageHeight }}
    >
      <div
        className="grid-column-headers"
        role="row"
        aria-rowindex={1}
        style={{ height: COLUMN_HEADER }}
      >
        <button
          type="button"
          className="grid-corner"
          aria-label="Select all"
          style={{ width: ROW_HEADER }}
          onPointerDown={(e) => e.preventDefault()}
          onClick={onSelectAll}
        />
        {renderedCols.map(({ index, left, size, label }) => (
          <div
            key={index}
            role="columnheader"
            aria-colindex={index + 2}
            className="grid-header grid-column-header"
            data-on={ranges.some((r) => r.startCol <= index && index <= r.endCol)}
            style={{ left, width: size }}
          >
            {label}
          </div>
        ))}
      </div>
      {renderedRows.map(({ index: row, offset, size: height }) => (
        <div
          key={row}
          role="row"
          aria-rowindex={row + 2}
          className="grid-row"
          style={{ top: COLUMN_HEADER + offset + y.native - y.logical, height }}
        >
          <div
            role="rowheader"
            aria-colindex={1}
            className="grid-header grid-row-header"
            data-on={ranges.some((r) => r.startRow <= row && row <= r.endRow)}
            style={{ width: ROW_HEADER, fontSize: row + 1 >= 1_000_000 ? 10 : undefined }}
          >
            {row + 1}
          </div>
          {renderedCols.map(({ index: col, offset: colOffset, left, size: width, label }) => {
            const cell = cellAt(row, col);
            const value = cell?.value;
            const look = cellLook(formatAt(row, col), value);
            const style = value?.type === 'error' ? 'formula-error' : (value?.type ?? '');
            const isActive = row === active.row && col === active.col;
            const shown = isActive && editing !== undefined;
            const { selected, edges } = selectionStyle(ranges, row, col);
            const text = shown ? editing : cell === undefined ? undefined : display(cell);
            // Text overflows into the empty cells to its right, unless it wraps or is clipped.
            const maxWidth =
              !shown &&
              value?.type === 'text' &&
              text &&
              look.wrap === 'overflow' &&
              look.align === 'left'
                ? labelWidth(row, col, colOffset)
                : undefined;
            return (
              <div
                key={col}
                role="gridcell"
                aria-colindex={col + 2}
                aria-label={`${label}${row + 1}`}
                aria-selected={selected}
                className={`grid-cell ${shown ? 'editing' : style}${isActive ? ' active-cell' : ''}${edges}`}
                style={{ ...look.box, left, width }}
              >
                {text ? (
                  <span
                    className={maxWidth === undefined ? undefined : 'grid-label'}
                    style={{
                      ...look.text,
                      // A number format's colour ([Red]) wins over the text colour, as in Sheets.
                      ...(cell?.color === undefined || shown ? {} : { color: cell.color }),
                      maxWidth,
                      paddingInline: Math.min(4, (width - 1) / 2),
                    }}
                  >
                    {text}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
      {addTop <= y.native + y.size + ADD_ROWS_HEIGHT ? (
        <div className="grid-end" style={{ top: addTop, height: ADD_ROWS_HEIGHT }}>
          <form
            className="append-rows"
            style={{ paddingInlineStart: ROW_HEADER }}
            onSubmit={(e) => {
              e.preventDefault();
              if (addRows === 0) return;
              onAppendRows(rows.count + addRows);
            }}
          >
            <button type="submit" aria-disabled={addRows === 0} disabled={addRows === 0}>
              Add
            </button>
            <input
              aria-label="Rows to add"
              inputMode="numeric"
              value={addCount}
              onChange={(e) => setAddCount(e.currentTarget.value)}
            />
            <span>more rows at the bottom</span>
          </form>
        </div>
      ) : null}
    </div>
  );
}
