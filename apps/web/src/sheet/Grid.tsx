import type { CellView, Value } from '@usual-office/core';
import { type KeyboardEvent, type RefObject, useEffect, useMemo, useState } from 'react';

import { SheetIcon } from './SheetIcon.tsx';

// What is drawn: the top-left of the sheet. The sheet itself is far larger (see usual-core);
// drawing only what is in view is for when it is needed.
const ROWS = 100;
const COLS = 26;
const COLUMN_WIDTH = 100;
const ROW_HEADER_WIDTH = 44;

type Props = {
  input: RefObject<HTMLInputElement | null>;
  cells: CellView[];
  onSet: (row: number, col: number, input: string) => void;
  addressOf: (row: number, col: number) => string;
};

type At = { row: number; col: number };

function display(value: Value): string {
  switch (value.type) {
    case 'number':
      return String(value.value);
    case 'bool':
      return value.value ? 'TRUE' : 'FALSE';
    case 'empty':
      return '';
    case 'error':
    case 'text':
      return value.value;
  }
}

const MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * The cells, driven by a keyboard: arrows move, typing or Enter edits, Enter and Tab keep what
 * was typed, Escape drops it, Delete empties the cell.
 *
 * Every key goes to one input, the formula bar's, which keeps the focus all the time. A cell
 * shows what is being typed into it, but never has an input of its own: an input that appeared
 * when editing began would miss the keys typed before it took the focus, as fast typing (an
 * agent's, a test's) does.
 */
export function Grid({ input, cells, onSet, addressOf }: Props) {
  const [selected, setSelected] = useState<At>({ row: 0, col: 0 });
  const [editing, setEditing] = useState<string | undefined>();

  const byPlace = useMemo(() => new Map(cells.map((c) => [`${c.row}:${c.col}`, c])), [cells]);
  const current = byPlace.get(`${selected.row}:${selected.col}`);

  // The sheet takes the keyboard when it opens, so that typing goes into A1.
  useEffect(() => input.current?.focus(), [input]);

  function move(drow: number, dcol: number) {
    setSelected(({ row, col }) => ({
      row: Math.min(ROWS - 1, Math.max(0, row + drow)),
      col: Math.min(COLS - 1, Math.max(0, col + dcol)),
    }));
  }

  function commit() {
    if (editing !== undefined && editing !== (current?.input ?? '')) {
      onSet(selected.row, selected.col, editing);
    }
    setEditing(undefined);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (editing === undefined && !e.shiftKey) return setEditing(current?.input ?? '');
      commit();
      return move(e.shiftKey ? -1 : 1, 0);
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      commit();
      return move(0, e.shiftKey ? -1 : 1);
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      return setEditing(undefined);
    }
    if (editing !== undefined) return; // The input edits, as inputs do.

    const delta = MOVES[e.key];
    if (delta !== undefined) {
      e.preventDefault();
      move(...delta);
    } else if (e.key === 'F2') {
      e.preventDefault();
      setEditing(current?.input ?? '');
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (current !== undefined) onSet(selected.row, selected.col, '');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Typing replaces what the cell had: the input is emptied, and the key, not prevented,
      // then goes into it.
      e.currentTarget.value = '';
      setEditing('');
    }
  }

  const address = addressOf(selected.row, selected.col);
  return (
    <>
      <div className="formula">
        <div className="name-box">
          <input aria-label="Name box" value={address} readOnly />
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
        />
      </div>
      <div
        className="grid"
        role="grid"
        aria-label="Sheet"
        aria-rowcount={ROWS}
        aria-colcount={COLS}
        // A click on the grid must not take the focus from the input.
        onMouseDown={(e) => e.preventDefault()}
      >
        {/* An explicit width keeps the columns from squeezing into the viewport. */}
        <table style={{ width: ROW_HEADER_WIDTH + COLS * COLUMN_WIDTH }}>
          <colgroup>
            <col style={{ width: ROW_HEADER_WIDTH }} />
            <col span={COLS} style={{ width: COLUMN_WIDTH }} />
          </colgroup>
          <thead>
            <tr>
              <th className="corner" />
              {Array.from({ length: COLS }, (_header, col) => (
                <th key={col} scope="col">
                  {addressOf(0, col).replace(/\d+$/, '')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: ROWS }, (_row, row) => (
              <tr key={row}>
                <th scope="row">{row + 1}</th>
                {Array.from({ length: COLS }, (_cell, col) => {
                  const cell = byPlace.get(`${row}:${col}`);
                  const value = cell?.value;
                  const valueStyle = value?.type === 'error' ? 'formula-error' : value?.type;
                  const isSelected = row === selected.row && col === selected.col;
                  const shown = isSelected && editing !== undefined;
                  return (
                    <td
                      key={col}
                      role="gridcell"
                      aria-label={addressOf(row, col)}
                      aria-selected={isSelected}
                      className={shown ? 'editing' : valueStyle}
                      onClick={() => {
                        if (!isSelected) commit();
                        setSelected({ row, col });
                        input.current?.focus();
                      }}
                      onDoubleClick={() => {
                        setSelected({ row, col });
                        setEditing(cell?.input ?? '');
                        input.current?.focus();
                      }}
                    >
                      {shown ? editing : value === undefined ? null : display(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
