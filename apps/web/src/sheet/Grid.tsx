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
import { FormulaBarField } from './formula/FormulaBarField.tsx';
import { useCellEditing } from './formula/useCellEditing.tsx';
import {
  clamp,
  COLUMN_HEADER,
  DEFAULT_COLUMN_WIDTH,
  DEFAULT_ROW_HEIGHT,
  frozenArea,
  GridAxis,
  type HiddenRun,
  ROW_HEADER,
} from './gridGeometry.ts';
import { fitSize, resizeOps, resizeTargets } from './gridFit.ts';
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
  const onClear = (ranges: Range[]) => editor.apply({ type: 'clearCells', sheet, ranges });
  const onAppendRows = (rows: number) =>
    editor.apply({ type: 'setSheetSize', sheet, rows, columns: columnCount });
  const rows = useMemo(
    () =>
      new GridAxis(
        rowCount,
        DEFAULT_ROW_HEIGHT,
        layout.rows.map(({ row, height, hidden }) => [row, height, hidden]),
      ),
    [rowCount, layout.rows],
  );
  const cols = useMemo(
    () =>
      new GridAxis(
        columnCount,
        DEFAULT_COLUMN_WIDTH,
        layout.columns.map(({ col, width, hidden }) => [col, width, hidden]),
      ),
    [columnCount, layout.columns],
  );
  const viewport = useGridViewport(rows.total, cols.total);
  const [nameDraft, setNameDraft] = useState<string>();
  const [headerMenu, setHeaderMenu] = useState<{ x: number; y: number; axis: 'row' | 'col' }>();
  const drag = useRef<Drag>(undefined);
  const { active, last, prior } = selection;
  const ranges = [...prior, last];
  const data = useMemo(() => indexCells(cells), [cells]);
  const current = data.get(active.row, active.col);
  // The edit under way, kept by the editor: a formula's goes on while another sheet is shown.
  const formula = useCellEditing(editor, active, current?.input ?? '', {
    hit,
    go,
    reveal,
    step: (from, axis, delta, jump) =>
      jump
        ? shownCell(
            data.jump(from, axis, delta, axis === 'row' ? rowCount : columnCount),
            delta < 0 ? -1 : 1,
          )
        : step(from, axis, delta),
  });
  const { editing, setEditing } = formula;

  useLayoutEffect(() => input.current?.focus({ preventScroll: true }), [input]);
  useImperativeHandle(editor.goToCell, () => go);

  function focusCells() {
    input.current?.focus({ preventScroll: true });
  }

  function commit() {
    formula.commit();
  }

  /** The frozen rows and columns, as the view is now. */
  function frozenNow(view = viewport.read()) {
    return frozenArea(rows, cols, layout.frozenRows, layout.frozenColumns, {
      width: view.x.size,
      height: view.y.size,
    });
  }

  /** Scrolls a cell into the view. A frozen row or column is always in view; any other is
   * brought into the part that scrolls, not behind the frozen ones. */
  function reveal(at: CellRef, top?: number) {
    const view = viewport.read();
    const { x, y } = view;
    const frozen = frozenNow(view);
    const left =
      at.col < frozen.columns
        ? x.logical
        : cols.reveal(
            at.col,
            x.logical + frozen.fullWidth,
            Math.max(0, x.size - ROW_HEADER - frozen.fullWidth),
          ) - frozen.fullWidth;
    const start = top ?? y.logical;
    const down =
      at.row < frozen.rows
        ? start
        : rows.reveal(
            at.row,
            start + frozen.fullHeight,
            Math.max(0, y.size - COLUMN_HEADER - frozen.fullHeight),
          ) - frozen.fullHeight;
    viewport.scrollTo(left, down);
  }

  function go(at: CellRef, top?: number) {
    setSelection(single(at));
    reveal(at, top);
  }

  /** Moves along an axis, past hidden rows and columns; stays when all that way are hidden. */
  function step(from: CellRef, axis: Dimension, delta: number): CellRef {
    const along = axis === 'row' ? rows : cols;
    const direction = delta < 0 ? -1 : 1;
    return { ...from, [axis]: along.nearestShown(from[axis] + delta, direction) };
  }

  /** A cell reached by a jump, moved off hidden rows and columns the way it went. */
  function shownCell(at: CellRef, direction: 1 | -1 = 1): CellRef {
    return { row: rows.nearestShown(at.row, direction), col: cols.nearestShown(at.col, direction) };
  }

  function page(delta: number) {
    const view = viewport.read();
    const { y } = view;
    const frozen = frozenNow(view).fullHeight;
    const { first, count } = rows.wholeRows(
      y.logical + frozen,
      Math.max(0, y.size - COLUMN_HEADER - frozen),
    );
    const next = step(active, 'row', delta * count);
    const top =
      count === 0 ? y.logical : rows.offset(clamp(first + delta * count, 0, rowCount - 1)) - frozen;
    go(next, clamp(top, 0, y.logicalMax));
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (formula.onKey(e)) return;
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
          ? shownCell(
              data.jump(from, axis, delta, axis === 'row' ? rowCount : columnCount),
              delta < 0 ? -1 : 1,
            )
          : step(from, axis, delta);
      if (e.shiftKey) {
        setSelection(extend(selection, axis, advance));
        reveal(active);
      } else go(advance(active));
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(shownCell(ctrl ? ORIGIN : { row: active.row, col: 0 }));
    } else if (ctrl && e.key === 'End') {
      e.preventDefault();
      go(shownCell(data.end, -1));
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
    const view = viewport.read();
    const { x, y } = view;
    const left = clientX - rect.left - grid.clientLeft;
    const top = clientY - rect.top - grid.clientTop;
    if (left < 0 || top < 0 || left >= x.size || top >= y.size) return;
    const inRowHeader = left < ROW_HEADER;
    const inColHeader = top < COLUMN_HEADER;
    if (inRowHeader && inColHeader) return;
    // The frozen rows and columns do not scroll.
    const frozen = frozenNow(view);
    const inBodyX = left - ROW_HEADER;
    const inBodyY = top - COLUMN_HEADER;
    const col = inRowHeader
      ? cols.nearestShown(0)
      : cols.at(inBodyX < frozen.width ? inBodyX : x.logical + inBodyX);
    const row = inColHeader
      ? rows.nearestShown(0)
      : rows.at(inBodyY < frozen.height ? inBodyY : y.logical + inBodyY);
    if (row >= rowCount || col >= columnCount) return;
    const kind: SelectionKind = inRowHeader ? 'row' : inColHeader ? 'col' : 'cell';
    return { at: { row, col }, kind };
  }

  function startDrag(e: PointerEvent<HTMLDivElement>) {
    if (formula.pointerDown(e)) return;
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
    if (formula.pointerMove(e)) return;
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
    if (formula.pointerUp(e)) return;
    const gesture = drag.current;
    if (gesture?.pointer !== e.pointerId) return;
    updateDrag(e);
    // Scrolling at pointerdown would shift the cells the pointer is about to drag across.
    if (gesture.clickToReveal) reveal(gesture.clickToReveal);
    drag.current = undefined;
  }

  const frozenTop = rows.offset(Math.min(layout.frozenRows, rowCount));
  const frozenLeft = cols.offset(Math.min(layout.frozenColumns, columnCount));
  const all = between(ORIGIN, { row: rowCount - 1, col: columnCount - 1 });

  function onResize(axis: Dimension, index: number, size: number) {
    commit();
    editor.apply(
      resizeOps(sheet, axis, resizeTargets(axis, index, ranges, rowCount, columnCount), size),
    );
    focusCells();
  }

  function onFit(axis: Dimension, index: number) {
    commit();
    const content = {
      cells,
      formatAt: (row: number, col: number) => formats.get(cellKey(row, col)),
      merges: editor.view.merges,
      columnWidth: (col: number) => cols.size(col),
    };
    // Each row or column is fitted to its own contents.
    const ops = resizeTargets(axis, index, ranges, rowCount, columnCount).flatMap(([start, end]) =>
      Array.from({ length: end - start + 1 }, (_, i) =>
        resizeOps(sheet, axis, [[start + i, start + i]], fitSize(axis, start + i, content)),
      ).flat(),
    );
    editor.apply(ops);
    focusCells();
  }

  function onShow(axis: Dimension, run: HiddenRun) {
    commit();
    editor.apply({
      type: axis === 'col' ? 'showColumns' : 'showRows',
      sheet,
      start: run.start,
      end: run.end,
    });
    focusCells();
  }

  function onFreeze(axis: Dimension, count: number) {
    commit();
    const applied = editor.apply({
      type: 'freeze',
      sheet,
      rows: axis === 'row' ? count : layout.frozenRows,
      columns: axis === 'col' ? count : layout.frozenColumns,
    });
    // What is frozen starts at the first row or column: the rest scrolls on from right after it.
    if (applied) {
      const { x, y } = viewport.read();
      viewport.scrollTo(axis === 'col' ? 0 : x.logical, axis === 'row' ? 0 : y.logical);
    }
    focusCells();
  }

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
        <FormulaBarField text={editing}>
          <input
            ref={input}
            className="cell-input"
            aria-label="Cell input"
            value={editing ?? current?.input ?? ''}
            onChange={formula.onChange}
            onSelect={formula.onSelect}
            onPointerDown={formula.onBarPointerDown}
            onKeyDown={onKey}
            {...clipboardEvents(editor, editing !== undefined)}
          />
        </FormulaBarField>
      </div>
      <div
        ref={viewport.ref}
        className="grid"
        role="grid"
        aria-label="Sheet"
        aria-rowcount={rowCount + 1}
        aria-colcount={columnCount + 1}
        style={{ scrollPadding: `${COLUMN_HEADER + frozenTop}px 0 0 ${ROW_HEADER + frozenLeft}px` }}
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
          if (target?.kind === 'cell' && editing === undefined)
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
          editing={formula.cellEditing}
          frozenRows={layout.frozenRows}
          frozenColumns={layout.frozenColumns}
          onResize={onResize}
          onFit={onFit}
          onShow={onShow}
          onFreeze={onFreeze}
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
      {formula.assist}
    </>
  );
}
