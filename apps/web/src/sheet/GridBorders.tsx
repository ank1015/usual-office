// Cell borders, drawn over the cells and their gridlines, on the lines between cells: each
// with its colour, width and style. Lines inside a merged cell are not drawn.

import type { Border, BorderEdge, BorderLines, Range } from '@usual-office/core';
import type { CSSProperties } from 'react';

import type { GridPlacement } from './GridMerges.tsx';
import { lowerBound } from './gridGeometry.ts';
import { mergesIn } from './gridSelection.ts';
import './cellFormat.css';

/** How thick each style is drawn, in pixels. */
const WIDTH: Record<Border['style'], number> = {
  solid: 1,
  solidMedium: 2,
  solidThick: 3,
  dashed: 1,
  dotted: 1,
  double: 3,
};

function stroke({ style, color }: Border, horizontal: boolean): CSSProperties {
  const along = horizontal ? 'to right' : 'to bottom';
  switch (style) {
    case 'dashed':
      return {
        background: `repeating-linear-gradient(${along}, ${color} 0 4px, transparent 4px 7px)`,
      };
    case 'dotted':
      return {
        background: `repeating-linear-gradient(${along}, ${color} 0 1px, transparent 1px 2px)`,
      };
    case 'double':
      return horizontal
        ? { borderBlock: `1px solid ${color}`, background: 'white' }
        : { borderInline: `1px solid ${color}`, background: 'white' };
    default:
      return { background: color };
  }
}

/** The edges in the rows from `first` to `last`: edges come in row, then column order. */
function edgesIn(edges: BorderEdge[], first: number, last: number, fromCol: number, toCol: number) {
  const out: BorderEdge[] = [];
  for (let i = lowerBound(edges.length, (n) => (edges[n]?.row ?? Infinity) >= first); ; i++) {
    const edge = edges[i];
    if (edge === undefined || edge.row > last) break;
    if (edge.col >= fromCol && edge.col <= toCol) out.push(edge);
  }
  return out;
}

type Props = GridPlacement & { borders: BorderLines; merges: Range[] };

export function GridBorders({ borders, merges, ...at }: Props) {
  const { rows, cols, window, left, top } = at;
  const inside = mergesIn(merges, window);
  const lines: { key: string; style: CSSProperties }[] = [];

  const horizontal = edgesIn(
    borders.horizontal,
    window.startRow,
    window.endRow + 1,
    window.startCol,
    window.endCol,
  );
  for (const edge of horizontal) {
    const { row, col, border } = edge;
    if (
      inside.some(
        (m) => m.startRow < row && row <= m.endRow && m.startCol <= col && col <= m.endCol,
      )
    )
      continue;
    const width = WIDTH[border.style];
    // The gridline above a row is the last pixel of the row before it.
    const y = Math.max(
      top + rows.offset(row) - 1 - Math.floor(width / 2),
      row === 0 ? top : -Infinity,
    );
    const x = left + cols.offset(col) - 1;
    lines.push({
      key: `h${row}:${col}`,
      style: {
        top: y,
        left: Math.max(x, col === 0 ? left : -Infinity),
        width: left + cols.offset(col + 1) - Math.max(x, col === 0 ? left : -Infinity),
        height: width,
        ...stroke(border, true),
      },
    });
  }

  const vertical = edgesIn(
    borders.vertical,
    window.startRow,
    window.endRow,
    window.startCol,
    window.endCol + 1,
  );
  for (const edge of vertical) {
    const { row, col, border } = edge;
    if (
      inside.some(
        (m) => m.startCol < col && col <= m.endCol && m.startRow <= row && row <= m.endRow,
      )
    )
      continue;
    const width = WIDTH[border.style];
    const x = Math.max(
      left + cols.offset(col) - 1 - Math.floor(width / 2),
      col === 0 ? left : -Infinity,
    );
    const y = Math.max(top + rows.offset(row) - 1, row === 0 ? top : -Infinity);
    lines.push({
      key: `v${row}:${col}`,
      style: {
        left: x,
        top: y,
        width,
        height: top + rows.offset(row + 1) - y,
        ...stroke(border, false),
      },
    });
  }

  if (lines.length === 0) return null;
  return (
    <div className="grid-borders" aria-hidden="true">
      {lines.map(({ key, style }) => (
        <div key={key} style={style} />
      ))}
    </div>
  );
}
