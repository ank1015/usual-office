// Merge & Center and its menu, as Excel's (35): Merge & Center, Merge Across, Merge Cells,
// Unmerge Cells. A merge that would lose values asks first.

import type { MergeHow, Op, Range } from '@usual-office/core';

import type { Editor } from '../../editor.tsx';
import { contains, mergesIn, sameRange } from '../../gridSelection.ts';
import { openDialog, RibbonDialog } from '../controls.tsx';
import type { MenuEntry } from '../menu.tsx';

type How = MergeHow | 'center';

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

/** What each choice would do to the selection: those that change it are enabled. */
function choices(editor: Editor) {
  const { ranges, view } = editor;
  const range = ranges.length === 1 ? ranges[0] : undefined;
  const can = (how: MergeHow) => {
    if (range === undefined) return false;
    const made = merged(range, how);
    if (made.length === 0) return false;
    const now = view.merges.filter(
      (m) => contains(range, m.startRow, m.startCol) && contains(range, m.endRow, m.endCol),
    );
    return !(made.length === now.length && made.every((m, i) => sameRange(m, now[i] ?? m)));
  };
  return {
    range,
    isMerge: range !== undefined && view.merges.some((m) => sameRange(m, range)),
    all: can('all'),
    across: can('horizontally'),
    unmerge: ranges.some((r) => mergesIn(view.merges, r).length > 0),
  };
}

const LOSS: Record<How, string> = {
  all: 'Merging cells only keeps the upper-left value and discards other values.',
  center: 'Merging cells only keeps the upper-left value and discards other values.',
  vertically: 'Merging cells vertically only keeps the topmost values.',
  horizontally: 'Merging cells across only keeps the leftmost values.',
};

/** Whether merging would remove inputs: those not in the top-left of a merged cell made. */
function losesValues(editor: Editor, range: Range, how: How) {
  return editor.view.cells.some(
    ({ row, col }) =>
      contains(range, row, col) &&
      !(how === 'all' || how === 'center'
        ? row === range.startRow && col === range.startCol
        : how === 'horizontally'
          ? col === range.startCol
          : row === range.startRow),
  );
}

function opOf(editor: Editor, range: Range, how: How): Op {
  return how === 'center'
    ? { type: 'mergeAndCenter', sheet: editor.sheet, range }
    : { type: 'merge', sheet: editor.sheet, range, how };
}

function merge(editor: Editor, how: How) {
  const { range } = choices(editor);
  if (range === undefined) return;
  const apply = () => {
    editor.apply(opOf(editor, range, how));
    editor.focusGrid();
  };
  if (!losesValues(editor, range, how)) {
    apply();
    return;
  }
  openDialog((close) => (
    <RibbonDialog
      title="Merge cells"
      action="OK"
      close={close}
      submit={() => {
        close();
        apply();
      }}
    >
      <p>{LOSS[how]}</p>
    </RibbonDialog>
  ));
}

function unmerge(editor: Editor) {
  editor.apply(editor.ranges.map((range) => ({ type: 'unmerge', sheet: editor.sheet, range })));
  editor.focusGrid();
}

/** Merge & Center's main part: unmerges a merged cell, else merges and centres. */
export function mergeOrUnmerge(editor: Editor) {
  const c = choices(editor);
  if (c.isMerge) unmerge(editor);
  else if (c.all) merge(editor, 'center');
  else editor.focusGrid();
}

export function mergeEntries(editor: Editor): MenuEntry[] {
  const c = choices(editor);
  return [
    { type: 'heading', label: 'Merge & Unmerge Cells' },
    {
      label: 'Merge & Center',
      icon: 'merge-center',
      disabled: !c.all,
      run: () => merge(editor, 'center'),
    },
    {
      label: 'Merge Across',
      icon: 'merge-across',
      disabled: !c.across,
      run: () => merge(editor, 'horizontally'),
    },
    {
      label: 'Merge Cells',
      icon: 'merge-cells',
      disabled: !c.all,
      run: () => merge(editor, 'all'),
    },
    {
      label: 'Unmerge Cells',
      icon: 'unmerge-cells',
      disabled: !c.unmerge,
      run: () => unmerge(editor),
    },
  ];
}
