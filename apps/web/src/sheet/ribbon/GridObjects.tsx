import {
  type CellRef,
  type Drawing,
  type DrawingContent,
  type PivotTable,
  type Slicer,
  type Value,
  type Workbook,
  toA1,
} from '@usual-office/core';
import { type CSSProperties, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';

import { RibbonDialog, RibbonField } from './controls.tsx';

import { display } from '../clipboard.ts';
import { useEditor } from '../editor.tsx';
import { COLUMN_HEADER, ROW_HEADER, type GridAxis } from '../gridGeometry.ts';
import type { useGridViewport } from '../useGridViewport.ts';

const mime = {
  png: 'png',
  jpeg: 'jpeg',
  gif: 'gif',
  webp: 'webp',
  bmp: 'bmp',
  tiff: 'tiff',
  ico: 'x-icon',
};

export function Picture({ content }: { content: Extract<DrawingContent, { type: 'picture' }> }) {
  const picture = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = picture.current;
    if (!image) return;
    const bytes = new Uint8Array(content.bytes);
    const source = URL.createObjectURL(
      new Blob([bytes], { type: `image/${mime[content.format]}` }),
    );
    image.src = source;
    return () => URL.revokeObjectURL(source);
  }, [content]);
  return (
    <img
      ref={picture}
      className="sheet-object-picture"
      alt={content.altText ?? ''}
      draggable={false}
    />
  );
}

function shapeStyle(name: string): CSSProperties {
  const key = name.toLowerCase();
  if (/oval|circle|terminator/.test(key)) return { borderRadius: '50%' };
  if (/rounded/.test(key)) return { borderRadius: 14 };
  if (/triangle/.test(key)) return { clipPath: 'polygon(50% 0,100% 100%,0 100%)' };
  if (/diamond|decision/.test(key)) return { clipPath: 'polygon(50% 0,100% 50%,50% 100%,0 50%)' };
  if (/pentagon/.test(key)) return { clipPath: 'polygon(50% 0,100% 38%,82% 100%,18% 100%,0 38%)' };
  if (/hexagon/.test(key))
    return { clipPath: 'polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)' };
  if (/arrow/.test(key)) {
    const rotation = key.startsWith('left')
      ? 180
      : key.startsWith('up')
        ? 270
        : key.startsWith('down')
          ? 90
          : 0;
    return {
      clipPath: 'polygon(0 30%,62% 30%,62% 0,100% 50%,62% 100%,62% 70%,0 70%)',
      rotate: `${rotation}deg`,
    };
  }
  if (/star/.test(key))
    return {
      clipPath:
        'polygon(50% 0,62% 34%,100% 38%,71% 60%,81% 100%,50% 76%,19% 100%,29% 60%,0 38%,38% 34%)',
    };
  if (/callout/.test(key))
    return { clipPath: 'polygon(0 0,100% 0,100% 74%,40% 74%,18% 100%,22% 74%,0 74%)' };
  if (/line|connector/.test(key)) return { clipPath: 'polygon(2% 44%,98% 44%,98% 56%,2% 56%)' };
  return {};
}

function Illustration({ content }: { content: DrawingContent }) {
  if (content.type === 'picture') return <Picture content={content} />;
  const style = content.style;
  return (
    <div
      className="sheet-object-shape"
      style={{
        background: style?.fill ?? (content.type === 'shape' ? '#ddd5ec' : '#fffdfb'),
        color: style?.textColor,
        border: `1px solid ${style?.stroke ?? '#998bb5'}`,
        fontFamily: style?.font,
        fontSize: style?.fontSize ? `${style.fontSize}pt` : undefined,
        ...(content.type === 'shape' ? shapeStyle(content.shape) : {}),
      }}
    >
      {content.text}
    </div>
  );
}

// Workbook reads depend on its edit version because apply mutates it in place.
function readObjects(workbook: Workbook, sheet: string, _version: number) {
  return {
    drawings: workbook.drawings(sheet),
    pivots: workbook.pivotTables(sheet),
    slicers: workbook.slicers(sheet),
  };
}

const readPivot = (workbook: Workbook, sheet: string, id: string, _version: number) =>
  workbook.pivotData(sheet, id);

const readSlicer = (workbook: Workbook, sheet: string, id: string, _version: number) =>
  workbook.slicerValues(sheet, id);

type Point = { x: number; y: number };

export function GridObjects({
  rows,
  cols,
  viewport,
  frozenRows,
  frozenColumns,
}: {
  rows: GridAxis;
  cols: GridAxis;
  viewport: ReturnType<typeof useGridViewport>;
  frozenRows: number;
  frozenColumns: number;
}) {
  const editor = useEditor();
  const { sheet, workbook, version } = editor;
  const { drawings, pivots, slicers } = useMemo(
    () => readObjects(workbook, sheet, version),
    [workbook, sheet, version],
  );
  const { x, y } = viewport.view;
  function position(at: CellRef & { dx?: number; dy?: number }) {
    return {
      left:
        ROW_HEADER +
        cols.offset(at.col) +
        (at.dx ?? 0) +
        x.native -
        (at.col < frozenColumns ? 0 : x.logical),
      top:
        COLUMN_HEADER +
        rows.offset(at.row) +
        (at.dy ?? 0) +
        y.native -
        (at.row < frozenRows ? 0 : y.logical),
    };
  }
  return (
    <div className="sheet-object-layer">
      {pivots.map((entry) => (
        <PivotReport key={entry.id} pivot={entry} style={position(entry.anchor)} />
      ))}
      {slicers.map((entry) => (
        <SlicerPanel
          key={entry.id}
          slicer={entry}
          style={{ ...position(entry.anchor), width: entry.width, height: entry.height }}
        />
      ))}
      {drawings.map((drawing) =>
        drawing.placement.type === 'overCells' ? (
          <FloatingDrawing
            key={drawing.id}
            drawing={drawing}
            cols={cols}
            rows={rows}
            zoom={editor.zoom}
            style={position(drawing.placement.anchor)}
          />
        ) : null,
      )}
    </div>
  );
}

function FloatingDrawing({
  drawing,
  rows,
  cols,
  zoom,
  style,
}: {
  drawing: Drawing;
  rows: GridAxis;
  cols: GridAxis;
  zoom: number;
  style: CSSProperties;
}) {
  const editor = useEditor();
  const [delta, setDelta] = useState<Point>({ x: 0, y: 0 });
  const gesture = useRef<{ start: Point; resize: boolean }>(undefined);
  const [selected, setSelected] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [resizing, setResizing] = useState(false);
  const placement = drawing.placement;
  if (placement.type !== 'overCells') return null;
  const { anchor, width, height } = placement;
  const objectName =
    drawing.content.type === 'shape'
      ? drawing.content.shape
      : drawing.content.type === 'textBox'
        ? 'Text box'
        : drawing.content.altText || 'Picture';
  function start(event: PointerEvent<HTMLElement>, resize: boolean) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { start: { x: event.clientX, y: event.clientY }, resize };
    setSelected(true);
    setResizing(resize);
  }
  const travel = (
    event: PointerEvent<HTMLElement>,
    origin: Point,
    resizingObject: boolean,
  ): Point => ({
    x: Math.round(
      ((event.clientX - origin.x) *
        (!resizingObject && event.currentTarget.closest('.grid[data-direction=rtl]') ? -1 : 1)) /
        zoom,
    ),
    y: Math.round((event.clientY - origin.y) / zoom),
  });
  function move(event: PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (current) setDelta(travel(event, current.start, current.resize));
  }
  function finish(event: PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (!current) return;
    event.stopPropagation();
    gesture.current = undefined;
    const point = travel(event, current.start, current.resize);
    setDelta({ x: 0, y: 0 });
    setResizing(false);
    if (!point.x && !point.y) return;
    const left = Math.max(
      0,
      Math.min(cols.total - 1, cols.offset(anchor.col) + anchor.dx + point.x),
    );
    const top = Math.max(
      0,
      Math.min(rows.total - 1, rows.offset(anchor.row) + anchor.dy + point.y),
    );
    const col = cols.at(left),
      row = rows.at(top);
    const next = current.resize
      ? {
          ...placement,
          width: Math.max(12, Math.min(2000, width + point.x)),
          height: Math.max(12, Math.min(2000, height + point.y)),
        }
      : {
          ...placement,
          anchor: { row, col, dx: left - cols.offset(col), dy: top - rows.offset(row) },
        };
    editor.apply({
      type: 'setDrawing',
      sheet: editor.sheet,
      drawing: { ...drawing, placement: next },
    });
  }
  function remove() {
    if (editor.apply({ type: 'removeDrawing', sheet: editor.sheet, id: drawing.id }))
      editor.focusGrid();
  }
  return (
    <div
      className="sheet-object-card sheet-object-drawing"
      role="group"
      aria-label={objectName}
      tabIndex={0}
      data-selected={selected}
      onFocus={() => setSelected(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setSelected(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Delete') {
          e.preventDefault();
          remove();
        }
      }}
      style={{
        ...style,
        width: resizing ? Math.max(12, width + delta.x) : width,
        height: resizing ? Math.max(12, height + delta.y) : height,
        translate: resizing ? undefined : `${delta.x}px ${delta.y}px`,
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (drawing.content.type !== 'picture') setDraft(drawing.content.text ?? '');
      }}
      onPointerDown={(event) => start(event, false)}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={() => {
        gesture.current = undefined;
        setDelta({ x: 0, y: 0 });
        setResizing(false);
      }}
    >
      <Illustration content={drawing.content} />
      {draft !== undefined && drawing.content.type !== 'picture' ? (
        <div
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <RibbonDialog
            title="Edit drawing text"
            close={() => setDraft(undefined)}
            submit={() => {
              if (drawing.content.type === 'picture') return;
              if (
                editor.apply({
                  type: 'setDrawing',
                  sheet: editor.sheet,
                  drawing: { ...drawing, content: { ...drawing.content, text: draft } },
                })
              )
                setDraft(undefined);
            }}
          >
            <RibbonField label="Text">
              <textarea value={draft} onChange={(event) => setDraft(event.target.value)} />
            </RibbonField>
          </RibbonDialog>
        </div>
      ) : null}
      {selected ? (
        <>
          <button
            type="button"
            className="sheet-object-remove"
            aria-label="Remove drawing"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={remove}
          >
            ×
          </button>
          <button
            type="button"
            className="sheet-object-resize"
            aria-label="Resize drawing"
            onPointerDown={(event) => start(event, true)}
          >
            ↘
          </button>
        </>
      ) : null}
    </div>
  );
}

function PivotReport({ pivot, style }: { pivot: PivotTable; style: CSSProperties }) {
  const editor = useEditor();
  const { workbook, sheet, version } = editor;
  const report = useMemo(
    () => readPivot(workbook, sheet, pivot.id, version),
    [workbook, sheet, pivot.id, version],
  );
  const groups = report.columnLabels.length === 0 ? [[]] : report.columnLabels;
  const columns = groups.flatMap((group) =>
    pivot.measures.map(({ field, aggregate }) =>
      [...group.map(display), `${aggregate} of ${report.fields[field] ?? 'value'}`].join(' · '),
    ),
  );
  const width = Math.max(1, pivot.rows.length);
  const columnTotals = report.columnTotals.flat();
  const showRowTotals = groups.length > 1;
  return (
    <section
      className="sheet-object-card sheet-pivot-report"
      aria-label={`PivotTable at ${toA1(pivot.anchor.row, pivot.anchor.col)}`}
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="sheet-object-remove"
        aria-label="Remove PivotTable"
        onClick={() =>
          editor.apply({ type: 'removePivotTable', sheet: editor.sheet, id: pivot.id })
        }
      >
        ×
      </button>
      <table>
        <thead>
          <tr>
            {pivot.rows.length === 0 ? (
              <th>PivotTable</th>
            ) : (
              pivot.rows.map((field) => <th key={field}>{report.fields[field]}</th>)
            )}
            {columns.map((label, index) => (
              <th key={index}>{label}</th>
            ))}
            {showRowTotals
              ? pivot.measures.map(({ field, aggregate }, index) => (
                  <th
                    key={index}
                  >{`Total · ${aggregate} of ${report.fields[field] ?? 'value'}`}</th>
                ))
              : null}
          </tr>
        </thead>
        <tbody>
          {report.values.slice(0, 300).map((values, row) => (
            <tr key={row}>
              {Array.from({ length: width }, (_, col) => (
                <th key={col} scope="row">
                  {report.rowLabels[row]?.[col] ? display(report.rowLabels[row][col]) : ''}
                </th>
              ))}
              {values.map((value, col) => (
                <td key={col}>{value ?? ''}</td>
              ))}
              {showRowTotals
                ? report.rowTotals[row]?.map((value, col) => <td key={col}>{value ?? ''}</td>)
                : null}
            </tr>
          ))}
        </tbody>
        {pivot.rows.length > 0 && report.values.length > 0 ? (
          <tfoot>
            <tr>
              <th scope="row" colSpan={width}>
                Grand total
              </th>
              {(columnTotals.length ? columnTotals : report.grandTotals).map((value, col) => (
                <td key={col}>{value ?? ''}</td>
              ))}
              {showRowTotals
                ? report.grandTotals.map((value, col) => <td key={col}>{value ?? ''}</td>)
                : null}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </section>
  );
}

function sameValue(left: Value, right: Value) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function SlicerPanel({ slicer, style }: { slicer: Slicer; style: CSSProperties }) {
  const editor = useEditor();
  const { sheet, workbook, version } = editor;
  const values = useMemo(
    () => readSlicer(workbook, sheet, slicer.id, version),
    [workbook, sheet, slicer.id, version],
  );
  const pivot = slicer.pivots[0];
  const label = pivot ? workbook.pivotData(sheet, pivot).fields[slicer.field] : undefined;
  const update = (selected: Value[]) =>
    editor.apply({ type: 'setSlicer', sheet, slicer: { ...slicer, selected } });
  return (
    <section
      className="sheet-object-card sheet-slicer"
      aria-label={label ? `Slicer for ${label}` : 'Slicer'}
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="slicer-heading">
        <strong>{label ?? 'Slicer'}</strong>
        <button
          type="button"
          className="sheet-tool"
          aria-label="Clear slicer"
          onClick={() => update([])}
        >
          Clear
        </button>
        <button
          type="button"
          className="sheet-tool"
          aria-label="Remove slicer"
          onClick={() => editor.apply({ type: 'removeSlicer', sheet, id: slicer.id })}
        >
          ×
        </button>
      </div>
      <div className="slicer-options">
        {values.slice(0, 300).map((value, index) => {
          const selected = slicer.selected.some((entry) => sameValue(entry, value));
          return (
            <button
              key={index}
              type="button"
              aria-pressed={slicer.selected.length === 0 || selected}
              onClick={(event) =>
                update(
                  event.shiftKey || event.metaKey || event.ctrlKey
                    ? selected
                      ? slicer.selected.filter((entry) => !sameValue(entry, value))
                      : [...slicer.selected, value]
                    : [value],
                )
              }
            >
              {display(value) || '(blank)'}
            </button>
          );
        })}
      </div>
    </section>
  );
}
