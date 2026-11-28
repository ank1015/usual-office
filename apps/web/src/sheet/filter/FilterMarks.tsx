// What a filter draws over the cells of a pane: the green outline of its range, and the button
// in each of its header cells that opens that column's filter menu (a funnel, filled, when the
// column has criteria).

import { type GridPlacement, rangeBox } from '../GridMerges.tsx';
import { columnName, openFilterMenu, useFilterPopup, useSheetFilter } from './sheetFilter.ts';
import './filter.css';

const BUTTON = 18;

export function FilterIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
      {on ? (
        <path d="M1.5 2.5h11L8.25 7.25v4.25l-2.5 1.25v-5.5z" fill="currentColor" />
      ) : (
        <path
          d="M2 3.5h10M4 7h6M6 10.5h2"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function FilterMarks(placement: GridPlacement) {
  const { filter } = useSheetFilter();
  const popup = useFilterPopup();
  if (filter === null) return null;
  const { range } = filter;
  const { window, rows, cols } = placement;
  const shown = {
    startRow: Math.max(range.startRow, window.startRow),
    endRow: Math.min(range.endRow, window.endRow),
    startCol: Math.max(range.startCol, window.startCol),
    endCol: Math.min(range.endCol, window.endCol),
  };
  if (shown.startRow > shown.endRow || shown.startCol > shown.endCol) return null;
  // Only the sides of the range this pane shows are drawn: the rest is in another pane, or
  // scrolled away.
  const box = rangeBox(placement, shown);
  const sides = {
    borderTopWidth: shown.startRow === range.startRow ? 1 : 0,
    borderBottomWidth: shown.endRow === range.endRow ? 1 : 0,
    borderLeftWidth: shown.startCol === range.startCol ? 1 : 0,
    borderRightWidth: shown.endCol === range.endCol ? 1 : 0,
  };
  const header = range.startRow;
  const headerShown = shown.startRow === header && rows.size(header) > 0;
  const columns: number[] = [];
  if (headerShown) {
    for (let col = shown.startCol; col <= shown.endCol; col++) {
      if (cols.size(col) >= BUTTON) columns.push(col);
    }
  }
  const height = rows.size(header);
  const top = placement.top + rows.offset(header) + Math.max(0, (height - BUTTON) / 2);
  const filtered = new Set(filter.criteria.map((c) => c.column));
  return (
    <>
      <div
        className="filter-outline"
        style={{
          left: box.left - 1,
          top: box.top - 1,
          width: box.width + 1,
          height: box.height + 1,
          ...sides,
        }}
      />
      {columns.map((col) => {
        const name = columnName(col);
        const on = filtered.has(col);
        return (
          <button
            key={col}
            type="button"
            className="filter-button"
            aria-label={`Filter column ${name}`}
            aria-description={on ? 'Filtered' : undefined}
            aria-haspopup="dialog"
            aria-expanded={popup?.kind === 'menu' && popup.column === col}
            data-on={on}
            style={{
              left: placement.left + cols.offset(col + 1) - BUTTON - 3,
              top,
              width: BUTTON,
              height: Math.min(BUTTON, height),
            }}
            // The grid would select under it, and the keyboard must stay on the cells.
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              const at = e.currentTarget.getBoundingClientRect();
              openFilterMenu(col, { x: at.left, y: at.bottom });
            }}
          >
            <FilterIcon on={on} />
          </button>
        );
      })}
    </>
  );
}
