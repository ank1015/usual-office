// Borders and merging.

import type {
  Border,
  BorderEdge,
  BorderPatch,
  BorderStyle,
  MergeHow,
  Range,
} from '@usual-office/core';
import { type CSSProperties, useEffect, useRef, useState } from 'react';

import { type Editor, useEditor } from '../editor.tsx';
import { contains, mergesIn, sameRange } from '../gridSelection.ts';
import type { Shortcut } from '../shortcuts.ts';
import { SheetIcon, type SheetIconName } from '../SheetIcon.tsx';
import { ColorPicker } from './ColorPicker.tsx';
import { eachRange } from './actions.ts';
import { MenuItem, PopupTool, Tool } from './tools.tsx';
import '../cellFormat.css';

export const cellShortcuts: Shortcut[] = [];

type Side = keyof BorderPatch;
const SIDES: Side[] = ['top', 'bottom', 'left', 'right', 'innerHorizontal', 'innerVertical'];

const CHOICES: { label: string; icon: SheetIconName; sides: Side[] }[][] = [
  [
    { label: 'All borders', icon: 'b-all', sides: SIDES },
    { label: 'Inner borders', icon: 'b-inner', sides: ['innerHorizontal', 'innerVertical'] },
    { label: 'Horizontal borders', icon: 'b-h', sides: ['innerHorizontal'] },
    { label: 'Vertical borders', icon: 'b-v', sides: ['innerVertical'] },
    { label: 'Outer borders', icon: 'b-outer', sides: ['top', 'bottom', 'left', 'right'] },
  ],
  [
    { label: 'Left border', icon: 'b-left', sides: ['left'] },
    { label: 'Top border', icon: 'b-top', sides: ['top'] },
    { label: 'Right border', icon: 'b-right', sides: ['right'] },
    { label: 'Bottom border', icon: 'b-bottom', sides: ['bottom'] },
  ],
];

const STYLES: { label: string; style: BorderStyle }[] = [
  { label: 'Solid', style: 'solid' },
  { label: 'Medium', style: 'solidMedium' },
  { label: 'Thick', style: 'solidThick' },
  { label: 'Dashed', style: 'dashed' },
  { label: 'Dotted', style: 'dotted' },
  { label: 'Double', style: 'double' },
];

const DEFAULT_PEN: Border = { style: 'solid', color: '#000000' };

/** Beyond this many lines, a border choice is not checked for being there already. */
const MOST_LINES_CHECKED = 20_000;

/** A sample of a line style, as the style menu shows it. */
function LineSample({ style, width = 40 }: { style: BorderStyle; width?: number }) {
  const line = { stroke: 'currentColor', fill: 'none' };
  const thickness = style === 'solidMedium' ? 2 : style === 'solidThick' ? 3 : 1;
  return (
    <svg width={width} height={10} aria-hidden="true" className="line-sample">
      {style === 'double' ? (
        <path d={`M0 3.5h${width}M0 6.5h${width}`} {...line} strokeWidth={1} />
      ) : (
        <path
          d={`M0 5h${width}`}
          {...line}
          strokeWidth={thickness}
          strokeDasharray={style === 'dashed' ? '4 3' : style === 'dotted' ? '1 1' : undefined}
        />
      )}
    </svg>
  );
}

const lineKey = (row: number, col: number) => `${row}:${col}`;
const rowsOf = (first: number, last: number) => ({ first, last });
const indexLines = (edges: BorderEdge[]) =>
  new Map(edges.map((edge) => [lineKey(edge.row, edge.col), edge.border]));

/** Each line a border choice draws in a range, as horizontal and vertical edges. */
function* linesOf(range: Range, side: Side): Generator<['h' | 'v', number, number]> {
  const { startRow, endRow, startCol, endCol } = range;
  const horizontal = {
    top: rowsOf(startRow, startRow),
    bottom: rowsOf(endRow + 1, endRow + 1),
    innerHorizontal: rowsOf(startRow + 1, endRow),
  } as Partial<Record<Side, { first: number; last: number }>>;
  const vertical = {
    left: rowsOf(startCol, startCol),
    right: rowsOf(endCol + 1, endCol + 1),
    innerVertical: rowsOf(startCol + 1, endCol),
  } as Partial<Record<Side, { first: number; last: number }>>;
  const h = horizontal[side];
  if (h !== undefined) {
    for (let row = h.first; row <= h.last; row++)
      for (let col = startCol; col <= endCol; col++) yield ['h', row, col];
  }
  const v = vertical[side];
  if (v !== undefined) {
    for (let row = startRow; row <= endRow; row++)
      for (let col = v.first; col <= v.last; col++) yield ['v', row, col];
  }
}

function lineCount(range: Range, sides: Side[]) {
  const rows = range.endRow - range.startRow + 1;
  const cols = range.endCol - range.startCol + 1;
  return sides.length * (rows + 1) * (cols + 1);
}

/** Whether a line is inside a merged cell, where it is not drawn. */
function hidden(merges: Range[], kind: 'h' | 'v', row: number, col: number) {
  return kind === 'h'
    ? merges.some((m) => m.startRow < row && row <= m.endRow && contains(m, row, col))
    : merges.some((m) => m.startCol < col && col <= m.endCol && contains(m, row, col));
}

/**
 * Sets the chosen borders with the pen on each range of the selection. As in Sheets, choosing
 * borders that are all there already, with the same pen, takes them off.
 */
function setBorders(editor: Editor, sides: Side[] | null, pen: Border) {
  const { borders, merges } = editor.view;
  if (sides === null) {
    const none = Object.fromEntries(SIDES.map((side) => [side, null])) as BorderPatch;
    return editor.apply(
      editor.ranges.map((range) => ({
        type: 'setBorders',
        sheet: editor.sheet,
        range,
        borders: none,
      })),
    );
  }
  const lines = { h: indexLines(borders.horizontal), v: indexLines(borders.vertical) };
  const there = editor.ranges.every((range) => {
    if (lineCount(range, sides) > MOST_LINES_CHECKED) return false;
    const inside = mergesIn(merges, range);
    let any = false;
    for (const side of sides) {
      for (const [kind, row, col] of linesOf(range, side)) {
        if (hidden(inside, kind, row, col)) continue;
        const border = lines[kind].get(lineKey(row, col));
        if (border?.style !== pen.style || border.color !== pen.color) return false;
        any = true;
      }
    }
    return any;
  });
  const patch = Object.fromEntries(sides.map((side) => [side, there ? null : pen])) as BorderPatch;
  // The keyboard stays in the dialog, which stays open for more choices, as in Sheets.
  return editor.apply(
    editor.ranges.map((range) => ({
      type: 'setBorders',
      sheet: editor.sheet,
      range,
      borders: patch,
    })),
  );
}

function BordersTool() {
  const editor = useEditor();
  const [pen, setPen] = useState<Border>(DEFAULT_PEN);
  const pens = useRef<HTMLDivElement>(null);
  /** Closes a picker of the pen, back in the borders dialog. */
  function back(close: () => void, opener: string) {
    close();
    pens.current?.querySelector<HTMLElement>(`[aria-label="${opener}"]`)?.focus();
  }
  return (
    <PopupTool label="Borders" icon="borders" caret={false} role="dialog">
      {() => (
        <>
          {CHOICES.map((row, i) => (
            <div key={i} className="icon-row">
              {row.map(({ label, icon, sides }) => (
                <BorderButton
                  key={label}
                  label={label}
                  icon={icon}
                  onClick={() => setBorders(editor, sides, pen)}
                />
              ))}
              {i === 1 ? (
                <BorderButton
                  label="Clear borders"
                  icon="b-none"
                  onClick={() => setBorders(editor, null, pen)}
                />
              ) : null}
            </div>
          ))}
          <hr className="menu-divider" />
          <div ref={pens} className="icon-row">
            <PopupTool
              label="Border color"
              icon="textcolor"
              caret={false}
              role="dialog"
              className="border-color-tool"
              style={{ '--swatch': pen.color } as CSSProperties}
            >
              {({ close }) => (
                <ColorPicker
                  value={pen.color}
                  onPick={(color) => {
                    setPen({ ...pen, color: color ?? DEFAULT_PEN.color });
                    back(close, 'Border color');
                  }}
                />
              )}
            </PopupTool>
            <PopupTool
              label="Border style"
              className="border-style-tool"
              popupClassName="border-style-menu"
              content={<LineSample style={pen.style} />}
            >
              {({ close }) => (
                <>
                  {STYLES.map(({ label, style }) => (
                    <button
                      key={style}
                      type="button"
                      role="menuitemradio"
                      aria-label={label}
                      aria-checked={pen.style === style}
                      tabIndex={-1}
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setPen({ ...pen, style });
                        back(close, 'Border style');
                      }}
                    >
                      <span className="menu-check">
                        {pen.style === style ? <SheetIcon name="check" size={16} /> : null}
                      </span>
                      <LineSample style={style} width={64} />
                    </button>
                  ))}
                </>
              )}
            </PopupTool>
          </div>
        </>
      )}
    </PopupTool>
  );
}

function BorderButton({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: SheetIconName;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="sheet-tool"
      aria-label={label}
      data-focusable
      tabIndex={-1}
      onPointerDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <SheetIcon name={icon} />
    </button>
  );
}

/** The merged cells merging the range would make. */
function merged(range: Range, how: MergeHow): Range[] {
  if (how === 'all')
    return range.startRow === range.endRow && range.startCol === range.endCol ? [] : [range];
  const out: Range[] = [];
  if (how === 'horizontally' && range.startCol < range.endCol) {
    for (let row = range.startRow; row <= range.endRow; row++)
      out.push({ ...range, startRow: row, endRow: row });
  }
  if (how === 'vertically' && range.startRow < range.endRow) {
    for (let col = range.startCol; col <= range.endCol; col++)
      out.push({ ...range, startCol: col, endCol: col });
  }
  return out;
}

/** What each merge choice would do to the selection: Sheets enables those that change it. */
function mergeChoices(editor: Editor) {
  const { ranges, view } = editor;
  const range = ranges.length === 1 ? ranges[0] : undefined;
  const touched = ranges.some((r) => mergesIn(view.merges, r).length > 0);
  const can = (how: MergeHow) => {
    if (range === undefined) return false;
    const made = merged(range, how);
    if (made.length === 0) return false;
    const now = view.merges.filter(
      (m) => contains(range, m.startRow, m.startCol) && contains(range, m.endRow, m.endCol),
    );
    return !(made.length === now.length && made.every((m, i) => sameRange(m, now[i] ?? m)));
  };
  const isMerge = range !== undefined && view.merges.some((m) => sameRange(m, range));
  return {
    range,
    isMerge,
    all: can('all'),
    vertically: can('vertically'),
    horizontally: can('horizontally'),
    unmerge: touched,
  };
}

const LOSS: Record<MergeHow, string> = {
  all: 'Merging cells only preserves the top-leftmost value. Merge anyway?',
  vertically: 'Merging cells vertically only preserves the topmost values. Merge anyway?',
  horizontally: 'Merging cells horizontally only preserves the leftmost values. Merge anyway?',
};

/** Whether merging would remove inputs: those not in the top-left of a merged cell made. */
function losesValues(editor: Editor, range: Range, how: MergeHow) {
  return editor.view.cells.some(
    ({ row, col }) =>
      contains(range, row, col) &&
      !(how === 'all'
        ? row === range.startRow && col === range.startCol
        : how === 'horizontally'
          ? col === range.startCol
          : row === range.startRow),
  );
}

/** Sheets' warning before a merge that loses values, in the page. */
function MergeWarning({
  how,
  onMerge,
  onClose,
}: {
  how: MergeHow;
  onMerge: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    ok.current?.focus();
  }, []);
  return (
    <dialog ref={dialog} className="merge-dialog" aria-label="Merge cells" onClose={onClose}>
      <p>{LOSS[how]}</p>
      <div className="dialog-buttons">
        <button type="button" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
        <button
          ref={ok}
          type="button"
          className="confirm"
          onClick={() => {
            onMerge();
            dialog.current?.close();
          }}
        >
          OK
        </button>
      </div>
    </dialog>
  );
}

function MergeTools() {
  const editor = useEditor();
  const choices = mergeChoices(editor);
  const [warning, setWarning] = useState<{ range: Range; how: MergeHow }>();

  function apply(range: Range, how: MergeHow) {
    editor.apply({ type: 'merge', sheet: editor.sheet, range, how });
    editor.focusGrid();
  }

  function merge(how: MergeHow) {
    const { range } = choices;
    if (range === undefined) return;
    if (losesValues(editor, range, how)) setWarning({ range, how });
    else apply(range, how);
  }

  function unmerge() {
    eachRange(editor, (range) => [{ type: 'unmerge', sheet: editor.sheet, range }]);
  }

  return (
    <span className="merge-tools">
      <Tool
        label="Merge cells"
        icon="merge"
        className="merge-main"
        pressed={choices.isMerge}
        disabled={!choices.isMerge && !choices.all}
        onClick={() => (choices.isMerge ? unmerge() : merge('all'))}
      />
      <PopupTool label="Select merge type" popupLabel="Merge cells" className="merge-type">
        {({ close }) => (
          <>
            <MenuItem
              disabled={!choices.all}
              onSelect={() => {
                close();
                merge('all');
              }}
            >
              Merge all
            </MenuItem>
            <MenuItem
              disabled={!choices.vertically}
              onSelect={() => {
                close();
                merge('vertically');
              }}
            >
              Merge vertically
            </MenuItem>
            <MenuItem
              disabled={!choices.horizontally}
              onSelect={() => {
                close();
                merge('horizontally');
              }}
            >
              Merge horizontally
            </MenuItem>
            <MenuItem
              disabled={!choices.unmerge}
              onSelect={() => {
                close();
                unmerge();
              }}
            >
              Unmerge
            </MenuItem>
          </>
        )}
      </PopupTool>
      {warning === undefined ? null : (
        <MergeWarning
          how={warning.how}
          onMerge={() => apply(warning.range, warning.how)}
          onClose={() => {
            setWarning(undefined);
            editor.focusGrid();
          }}
        />
      )}
    </span>
  );
}

export function CellTools() {
  return (
    <>
      <BordersTool />
      <MergeTools />
    </>
  );
}
