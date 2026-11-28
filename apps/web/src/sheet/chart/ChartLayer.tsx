// The charts over a pane of the grid. Each chart is drawn in the pane its anchor cell is in, at
// the anchor's place in that pane, so it scrolls with its cell (and is scaled with the stage).
// A chart is selected by clicking it: a frame with handles to resize it, dragging it moves it,
// Delete removes it, and its "⋮" menu edits, deletes or downloads it.

import type { ChartAnchor } from '@usual-office/core';
import { type PointerEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { useAutoScroll } from '../autoScroll.ts';
import { useEditor } from '../editor.tsx';
import type { GridAxis } from '../gridGeometry.ts';
import { usePanel } from '../panels.ts';
import { ChartMenu } from './ChartMenu.tsx';
import { CHART_UI, editChart, leaveChart, selectChart, useSelectedChart } from './chartStore.ts';
import { ChartSvg, type Hover } from './ChartSvg.tsx';
import { type ChartView, useCharts } from './useCharts.ts';
import './chart.css';

/** The smallest a chart is made by resizing, in pixels. */
const MIN_SIZE = 40;
/** How far the pointer moves before a press on a chart becomes a drag. */
const DRAG_START = 3;

type Item = { index: number; offset: number };

/** The pane a chart is drawn in: by whether its anchor is in the frozen rows and columns. */
function paneOf(anchor: ChartAnchor, frozenRows: number, frozenColumns: number) {
  const top = anchor.row < frozenRows;
  const left = anchor.col < frozenColumns;
  if (top) return left ? 'grid-pane-corner' : 'grid-pane-top';
  return left ? 'grid-pane-left' : 'grid-pane-main';
}

export function ChartLayer({
  pane,
  rows,
  cols,
  rowItems,
  colItems,
}: {
  /** The pane's class (`grid-pane-main`...). */
  pane: string;
  rows: GridAxis;
  cols: GridAxis;
  rowItems: (Item & { top: number })[];
  colItems: (Item & { left: number })[];
}) {
  const { view } = useEditor();
  const views = useCharts();
  const [row, col] = [rowItems[0], colItems[0]];
  if (views.length === 0 || row === undefined || col === undefined) return null;
  const { frozenRows, frozenColumns } = view.layout;
  // Where the sheet's top-left corner is in this pane.
  const originX = col.left - col.offset;
  const originY = row.top - row.offset;
  return views
    .filter((v) => paneOf(v.chart.anchor, frozenRows, frozenColumns) === pane)
    .map((v) => (
      <ChartFrame key={v.chart.id} view={v} rows={rows} cols={cols} x={originX} y={originY} />
    ));
}

type Box = { x: number; y: number; width: number; height: number };
type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Gesture = {
  pointer: number;
  edge: Edge | 'move';
  startX: number;
  startY: number;
  /** The grid's scroll at the start, in screen pixels: dragged past its edge, it scrolls. */
  scrollX: number;
  scrollY: number;
  moved: boolean;
};

const EDGE_NAMES: Record<Edge, string> = {
  nw: 'from the top left',
  n: 'from the top',
  ne: 'from the top right',
  e: 'from the right',
  se: 'from the bottom right',
  s: 'from the bottom',
  sw: 'from the bottom left',
  w: 'from the left',
};
const EDGES = Object.keys(EDGE_NAMES) as Edge[];

/** A box moved, or resized from an edge, by a pointer's travel. */
function moved(box: Box, edge: Edge | 'move', dx: number, dy: number): Box {
  if (edge === 'move') return { ...box, x: Math.max(0, box.x + dx), y: Math.max(0, box.y + dy) };
  let { x, y, width, height } = box;
  if (edge.includes('e')) width = Math.max(MIN_SIZE, width + dx);
  if (edge.includes('s')) height = Math.max(MIN_SIZE, height + dy);
  if (edge.includes('w')) {
    const right = x + width;
    x = Math.max(0, Math.min(x + dx, right - MIN_SIZE));
    width = right - x;
  }
  if (edge.includes('n')) {
    const bottom = y + height;
    y = Math.max(0, Math.min(y + dy, bottom - MIN_SIZE));
    height = bottom - y;
  }
  return { x, y, width, height };
}

/** The anchor of a point of the sheet: the cell it is in, and how far into it. */
function anchorAt(rows: GridAxis, cols: GridAxis, x: number, y: number): ChartAnchor {
  const row = Math.min(rows.at(y), rows.count - 1);
  const col = Math.min(cols.at(x), cols.count - 1);
  return {
    row,
    col,
    dx: Math.round(Math.max(0, x - cols.offset(col))),
    dy: Math.round(Math.max(0, y - rows.offset(row))),
  };
}

function ChartFrame({
  view,
  rows,
  cols,
  x: originX,
  y: originY,
}: {
  view: ChartView;
  rows: GridAxis;
  cols: GridAxis;
  x: number;
  y: number;
}) {
  const editor = useEditor();
  const { panel } = usePanel();
  const { chart } = view;
  const selected = useSelectedChart() === chart.id;
  const frame = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture>(undefined);
  const [preview, setPreview] = useState<Box>();
  const [hover, setHover] = useState<Hover>();
  const [menu, setMenu] = useState<{ x: number; y: number } | 'button'>();
  const placed: Box = {
    x: cols.offset(chart.anchor.col) + chart.anchor.dx,
    y: rows.offset(chart.anchor.row) + chart.anchor.dy,
    width: chart.width,
    height: chart.height,
  };
  const box = preview ?? placed;
  const grid = () => frame.current?.closest<HTMLElement>('.grid');
  const scroller = useAutoScroll(grid, editor.zoom, (_, pointer) => {
    const next = travel(pointer.x, pointer.y);
    if (next !== undefined) setPreview(next);
  });

  // Pressing anywhere but on a chart, its menu or its editor deselects it.
  useEffect(() => {
    if (!selected) return;
    const onPress = (e: globalThis.PointerEvent) => {
      if (e.target instanceof Element && e.target.closest(`[${CHART_UI}]`)) return;
      leaveChart(panel);
    };
    window.addEventListener('pointerdown', onPress, true);
    return () => window.removeEventListener('pointerdown', onPress, true);
  }, [selected, panel]);

  // A chart selected (by a click, or by Insert chart) takes the keyboard, for Delete.
  useEffect(() => {
    if (selected && panel !== 'chart') frame.current?.focus({ preventScroll: true });
  }, [selected, panel]);

  function select() {
    selectChart(chart.id);
    frame.current?.focus({ preventScroll: true });
  }

  function start(e: PointerEvent<HTMLElement>, edge: Edge | 'move') {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();
    select();
    frame.current?.setPointerCapture(e.pointerId);
    gesture.current = {
      pointer: e.pointerId,
      edge,
      startX: e.clientX,
      startY: e.clientY,
      scrollX: grid()?.scrollLeft ?? 0,
      scrollY: grid()?.scrollTop ?? 0,
      moved: false,
    };
  }

  /** Where the gesture has taken the chart, with the pointer there. */
  function travel(clientX: number, clientY: number) {
    const g = gesture.current;
    if (g === undefined) return undefined;
    const scrolled = grid();
    const dx = (clientX - g.startX + (scrolled?.scrollLeft ?? 0) - g.scrollX) / editor.zoom;
    const dy = (clientY - g.startY + (scrolled?.scrollTop ?? 0) - g.scrollY) / editor.zoom;
    if (!g.moved && Math.hypot(dx, dy) < DRAG_START) return undefined;
    g.moved = true;
    return moved(placed, g.edge, dx, dy);
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    if (gesture.current?.pointer === e.pointerId) scroller.move(e.clientX, e.clientY);
  }

  function onUp(e: PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    if (gesture.current?.pointer !== e.pointerId) return;
    scroller.stop();
    const next = travel(e.clientX, e.clientY);
    gesture.current = undefined;
    setPreview(undefined);
    if (next === undefined) return;
    editor.apply({
      type: 'moveChart',
      chart: chart.id,
      anchor: anchorAt(rows, cols, next.x, next.y),
      width: Math.round(next.width),
      height: Math.round(next.height),
    });
  }

  function remove() {
    leaveChart(panel);
    editor.apply({ type: 'removeChart', chart: chart.id });
    editor.focusGrid();
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      leaveChart(panel);
      editor.focusGrid();
    } else if (mod && (key === 'z' || key === 'y')) {
      e.preventDefault();
      leaveChart(panel);
      if (key === 'y' || e.shiftKey) editor.redo();
      else editor.undo();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      editChart(chart.id);
    }
  }

  return (
    <div
      ref={frame}
      className={selected ? 'chart-frame selected' : 'chart-frame'}
      role="figure"
      aria-label={chart.spec.title || 'Chart'}
      tabIndex={-1}
      {...{ [CHART_UI]: '' }}
      style={{ left: originX + box.x, top: originY + box.y, width: box.width, height: box.height }}
      onPointerDown={(e) => start(e, 'move')}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onLostPointerCapture={() => {
        scroller.stop();
        gesture.current = undefined;
        setPreview(undefined);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        editChart(chart.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        select();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      onKeyDown={onKey}
    >
      <ChartSvg
        chart={{ ...chart, width: box.width, height: box.height }}
        data={view.data}
        formats={view.formats}
        hover={preview === undefined ? hover : undefined}
        onHover={setHover}
      />
      {selected ? (
        <>
          {EDGES.map((edge) => (
            <span
              key={edge}
              className={`chart-handle chart-handle-${edge}`}
              role="button"
              aria-label={`Resize chart ${EDGE_NAMES[edge]}`}
              onPointerDown={(e) => start(e, edge)}
            />
          ))}
          <button
            type="button"
            className="chart-more"
            aria-label="Chart menu"
            aria-haspopup="menu"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setMenu(menu === undefined ? 'button' : undefined)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="3.5" r="1.4" />
              <circle cx="8" cy="8" r="1.4" />
              <circle cx="8" cy="12.5" r="1.4" />
            </svg>
          </button>
        </>
      ) : null}
      {menu === undefined ? null : (
        <ChartMenu
          chart={chart}
          at={menu}
          frame={frame}
          onClose={() => {
            setMenu(undefined);
            frame.current?.focus({ preventScroll: true });
          }}
          onDelete={remove}
        />
      )}
    </div>
  );
}
