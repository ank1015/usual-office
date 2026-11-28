import { type CellRef, type Range, toA1 } from '@usual-office/core';
import {
  type KeyboardEvent,
  type PointerEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { clipboardEvents } from './clipboard.ts';
import { cellKey, useEditor } from './editor.tsx';
import {
  clamp,
  COLUMN_HEADER,
  DEFAULT_COLUMN_WIDTH,
  DEFAULT_ROW_HEIGHT,
  GridAxis,
  ROW_HEADER,
} from './gridGeometry.ts';
import {
  across,
  between,
  contains,
  type Dimension,
  extend,
  indexCells,
  parseSelection,
  type SelectionKind,
  single,
} from './gridSelection.ts';
import { GridWindow } from './GridWindow.tsx';
import { HeaderMenu } from './menu/HeaderMenu.tsx';
import { SheetIcon } from './SheetIcon.tsx';
import { runShortcut } from './shortcuts.ts';
import { useGridViewport } from './useGridViewport.ts';

const ORIGIN = { row: 0, col: 0 };
const MOVES: Record<string, [Dimension, number]> = {
  ArrowUp: ['row', -1],
  ArrowDown: ['row', 1],
  ArrowLeft: ['col', -1],
  ArrowRight: ['col', 1],
};

type Drag = { pointer: number; kind: SelectionKind; clickToReveal: CellRef | undefined };

function address(range: Range) {
  const first = toA1(range.startRow, range.startCol);
  if (range.startRow === range.endRow && range.startCol === range.endCol) return first;
  return `${first}:${toA1(range.endRow, range.endCol)}`;
}

/** The formula bar keeps the keyboard even when typing edits a cell. Mounting another cell input
 * at the start of editing would lose the keys typed before it could take focus. */
export function Grid() {
  const editor = useEditor();
  const { sheet, selection, setSelection } = editor;
  const input = editor.cellInput;
  const { layout, cells, formats } = editor.view;
  const { rowCount, columnCount } = layout;
  const onSet = (row: number, col: number, text: string) =>
    editor.apply({ type: 'setCell', sheet, row, col, input: text });
  const onClear = (ranges: Range[]) => editor.apply({ type: 'clearCells', sheet, ranges });
  const onAppendRows = (rows: number) =>
    editor.apply({ type: 'setSheetSize', sheet, rows, columns: columnCount });
  const rows = useMemo(
    () =>
      new GridAxis(
        rowCount,
        DEFAULT_ROW_HEIGHT,
        layout.rows.map(({ row, height }) => [row, height]),
      ),
    [rowCount, layout.rows],
  );
  const cols = useMemo(
    () =>
      new GridAxis(
        columnCount,
        DEFAULT_COLUMN_WIDTH,
        layout.columns.map(({ col, width }) => [col, width]),
      ),
    [columnCount, layout.columns],
  );
  const viewport = useGridViewport(rows.total, cols.total);
  const [editing, setEditing] = useState<string>();
  const [nameDraft, setNameDraft] = useState<string>();
  const [headerMenu, setHeaderMenu] = useState<{ x: number; y: number; axis: 'row' | 'col' }>();
  const drag = useRef<Drag>(undefined);
  const { active, last, prior } = selection;
  const ranges = [...prior, last];
  const data = useMemo(() => indexCells(cells), [cells]);
  const current = data.get(active.row, active.col);

  useLayoutEffect(() => input.current?.focus({ preventScroll: true }), [input]);
  useImperativeHandle(editor.goToCell, () => go);

  function focusCells() {
    input.current?.focus({ preventScroll: true });
  }

  function commit() {
    if (editing !== undefined && editing !== (current?.input ?? '')) {
      onSet(active.row, active.col, editing);
    }
    setEditing(undefined);
  }

  function reveal(at: CellRef, top?: number) {
    const { x, y } = viewport.read();
    viewport.scrollTo(
      cols.reveal(at.col, x.logical, Math.max(0, x.size - ROW_HEADER)),
      rows.reveal(at.row, top ?? y.logical, Math.max(0, y.size - COLUMN_HEADER)),
    );
  }

  function go(at: CellRef, top?: number) {
    setSelection(single(at));
    reveal(at, top);
  }

  function step(from: CellRef, axis: Dimension, delta: number): CellRef {
    return {
      ...from,
      [axis]: clamp(from[axis] + delta, 0, (axis === 'row' ? rowCount : columnCount) - 1),
    };
  }

  function page(delta: number) {
    const { y } = viewport.read();
    const { first, count } = rows.wholeRows(y.logical, Math.max(0, y.size - COLUMN_HEADER));
    const next = step(active, 'row', delta * count);
    const top =
      count === 0 ? y.logical : rows.offset(clamp(first + delta * count, 0, rowCount - 1));
    go(next, Math.min(top, y.logicalMax));
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (runShortcut(e, editor, editing !== undefined)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (editing === undefined && !e.shiftKey) return setEditing(current?.input ?? '');
      commit();
      return go(step(active, 'row', e.shiftKey ? -1 : 1));
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      commit();
      return go(step(active, 'col', e.shiftKey ? -1 : 1));
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      return setEditing(undefined);
    }
    if (editing !== undefined) return;

    const ctrl = e.ctrlKey || e.metaKey;
    const move = MOVES[e.key];
    if (move !== undefined) {
      e.preventDefault();
      const [axis, delta] = move;
      const advance = (from: CellRef) =>
        ctrl
          ? data.jump(from, axis, delta, axis === 'row' ? rowCount : columnCount)
          : step(from, axis, delta);
      if (e.shiftKey) {
        setSelection(extend(selection, axis, advance));
        reveal(active);
      } else go(advance(active));
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(ctrl ? ORIGIN : { row: active.row, col: 0 });
    } else if (ctrl && e.key === 'End') {
      e.preventDefault();
      go(data.end);
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      page(e.key === 'PageDown' ? 1 : -1);
    } else if (ctrl && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelection({ active, prior: [], last: all });
    } else if (e.key === ' ' && (ctrl || e.shiftKey)) {
      e.preventDefault();
      setSelection({
        ...selection,
        last: across(last, ctrl ? 'col' : 'row', rowCount, columnCount),
      });
    } else if (e.key === 'F2') {
      e.preventDefault();
      setEditing(current?.input ?? '');
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (cells.some(({ row, col }) => ranges.some((range) => contains(range, row, col)))) {
        onClear(ranges);
      }
    } else if (e.key.length === 1 && !ctrl && !e.altKey) {
      // Let the key go into an empty formula input, replacing the old contents.
      e.currentTarget.value = '';
      setEditing('');
    }
  }

  function onNameKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    e.preventDefault();
    if (e.key === 'Enter') {
      const range = parseSelection(e.currentTarget.value, rowCount, columnCount);
      if (range) {
        commit();
        const at = { row: range.startRow, col: range.startCol };
        setSelection({ active: at, prior: [], last: range });
        reveal(at);
      }
    }
    setNameDraft(undefined);
    focusCells();
  }

  function hit(clientX: number, clientY: number) {
    const grid = viewport.ref.current;
    if (!grid) return;
    const rect = grid.getBoundingClientRect();
    const { x, y } = viewport.read();
    const left = clientX - rect.left;
    const top = clientY - rect.top;
    if (left < 0 || top < 0 || left >= x.size || top >= y.size) return;
    const inRowHeader = left < ROW_HEADER;
    const inColHeader = top < COLUMN_HEADER;
    if (inRowHeader && inColHeader) return;
    const col = inRowHeader ? 0 : cols.at(x.logical + left - ROW_HEADER);
    const row = inColHeader ? 0 : rows.at(y.logical + top - COLUMN_HEADER);
    if (row >= rowCount || col >= columnCount) return;
    const kind: SelectionKind = inRowHeader ? 'row' : inColHeader ? 'col' : 'cell';
    return { at: { row, col }, kind };
  }

  function startDrag(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    const target = hit(e.clientX, e.clientY);
    if (!target) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointer: e.pointerId,
      kind: target.kind,
      clickToReveal: target.kind === 'cell' && !e.shiftKey ? target.at : undefined,
    };
    const at = e.shiftKey ? active : target.at;
    const add = target.kind === 'cell' && (e.ctrlKey || e.metaKey);
    if (
      target.kind !== 'cell' ||
      at.row !== active.row ||
      at.col !== active.col ||
      e.shiftKey ||
      add
    )
      commit();
    setSelection({
      active: at,
      prior: add ? ranges : [],
      last: across(between(at, target.at), target.kind, rowCount, columnCount),
    });
    focusCells();
  }

  function updateDrag(e: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (gesture?.pointer !== e.pointerId) return;
    const target = hit(e.clientX, e.clientY);
    const click = gesture.clickToReveal;
    if (
      click &&
      (target?.kind !== 'cell' || click.row !== target.at.row || click.col !== target.at.col)
    ) {
      gesture.clickToReveal = undefined;
    }
    if (target?.kind !== gesture.kind) return;
    const next = across(between(active, target.at), target.kind, rowCount, columnCount);
    if (
      next.startRow === last.startRow &&
      next.startCol === last.startCol &&
      next.endRow === last.endRow &&
      next.endCol === last.endCol
    )
      return;
    commit();
    setSelection({ ...selection, last: next });
  }

  function endDrag(e: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (gesture?.pointer !== e.pointerId) return;
    updateDrag(e);
    // Scrolling at pointerdown would shift the cells the pointer is about to drag across.
    if (gesture.clickToReveal) reveal(gesture.clickToReveal);
    drag.current = undefined;
  }

  const all = between(ORIGIN, { row: rowCount - 1, col: columnCount - 1 });

  return (
    <>
      <div className="formula">
        <div className="name-box">
          <input
            aria-label="Name box"
            value={nameDraft ?? address(last)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setNameDraft(e.currentTarget.value)}
            onBlur={() => setNameDraft(undefined)}
            onKeyDown={onNameKey}
          />
          <SheetIcon name="caret" size={10} />
        </div>
        <span className="formula-fx">fx</span>
        <input
          ref={input}
          className="cell-input"
          aria-label="Cell input"
          value={editing ?? current?.input ?? ''}
          onChange={(e) => setEditing(e.currentTarget.value)}
          onKeyDown={onKey}
          {...clipboardEvents(editor, editing !== undefined)}
        />
      </div>
      <div
        ref={viewport.ref}
        className="grid"
        role="grid"
        aria-label="Sheet"
        aria-rowcount={rowCount + 1}
        aria-colcount={columnCount + 1}
        style={{ scrollPadding: `${COLUMN_HEADER}px 0 0 ${ROW_HEADER}px` }}
        onScroll={viewport.sync}
        onPointerDown={startDrag}
        onPointerMove={updateDrag}
        onPointerUp={endDrag}
        onLostPointerCapture={() => {
          drag.current = undefined;
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const target = hit(e.clientX, e.clientY);
          if (target === undefined) return;
          if (target.kind !== 'cell') {
            const { kind, at } = target;
            // Right-clicking a header outside the selected columns (rows) selects it first.
            const selected = ranges.some((r) =>
              kind === 'row'
                ? r.startCol === 0 && r.endCol === columnCount - 1 && contains(r, at.row, 0)
                : r.startRow === 0 && r.endRow === rowCount - 1 && contains(r, 0, at.col),
            );
            if (!selected) {
              commit();
              setSelection({
                active: at,
                prior: [],
                last: across(between(at, at), kind, rowCount, columnCount),
              });
            }
            setHeaderMenu({ x: e.clientX, y: e.clientY, axis: kind });
            return;
          }
          // Right-clicking outside the selection selects the cell first, as Sheets does.
          if (!ranges.some((r) => contains(r, target.at.row, target.at.col))) {
            commit();
            setSelection(single(target.at));
          }
          editor.setContextMenu({ x: e.clientX, y: e.clientY });
        }}
        onDoubleClick={(e) => {
          const target = hit(e.clientX, e.clientY);
          if (target?.kind === 'cell')
            setEditing(data.get(target.at.row, target.at.col)?.input ?? '');
        }}
      >
        <GridWindow
          rows={rows}
          cols={cols}
          viewport={viewport}
          selection={selection}
          cellAt={data.get}
          formatAt={(row, col) => formats.get(cellKey(row, col))}
          nextInputColumn={data.nextInputColumn}
          editing={editing}
          onSelectAll={() => {
            commit();
            setSelection({ active: ORIGIN, prior: [], last: all });
            focusCells();
          }}
          onAppendRows={(size) => {
            commit();
            onAppendRows(size);
            focusCells();
          }}
        />
      </div>
      {headerMenu === undefined ? null : (
        <HeaderMenu
          at={headerMenu}
          axis={headerMenu.axis}
          onClose={() => setHeaderMenu(undefined)}
        />
      )}
    </>
  );
}
