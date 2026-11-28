// The open sheet's links; opening one; and whether the insert link box is open. The box's state
// is kept outside React because shortcuts and menu items are given only the editor; `LinkLayer`
// shows it.

import { type Op, type Range, type Workbook } from '@usual-office/core';
import { useSyncExternalStore } from 'react';

import { cellKey, type Editor, useEditor } from '../editor.tsx';
import { closeParentheses } from '../formula/tokens.ts';
import { contains, type Selection, sameRange } from '../gridSelection.ts';
import type { Shortcut } from '../shortcuts.ts';
import { hrefOf, resolvePlace, typedLink, withTypedLink } from './linkUrl.ts';

type Cell = { sheet: string; row: number; col: number };

/** The cell the box links. `opened` counts openings: each starts the box afresh. */
type State = { at: Cell | undefined; opened: number };

let state: State = { at: undefined, opened: 0 };
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

/**
 * Opens the box on the active cell, to insert a link or edit the one it has. An edit under way
 * is put in first, as leaving the cell would.
 */
export function openLinkBox(editor: Editor) {
  const session = editor.edit.get();
  if (session !== undefined) {
    editor.edit.set(undefined);
    const input = closeParentheses(session.text);
    if (input !== session.initial) {
      editor.apply(withTypedLink({ type: 'setCell', ...session.origin, input }));
    }
  }
  const { row, col } = editor.selection.active;
  set({ at: { sheet: editor.sheet, row, col }, opened: state.opened + 1 });
}

export function closeLinkBox() {
  if (state.at !== undefined) set({ ...state, at: undefined });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLinkBox(): State {
  return useSyncExternalStore(subscribe, () => state);
}

export const linkShortcuts: Shortcut[] = [{ keys: 'mod+k', run: openLinkBox, whileEditing: true }];

// The links of one sheet as of one change, kept for the panes that draw it.
let cache:
  { workbook: Workbook; sheet: string; version: number; links: Map<string, string> } | undefined;

/** A sheet's links, by `row:col`. */
export function linksOf(editor: Pick<Editor, 'workbook' | 'sheet' | 'version'>, sheet?: string) {
  const { workbook, version } = editor;
  const of = sheet ?? editor.sheet;
  if (cache?.workbook !== workbook || cache.sheet !== of || cache.version !== version) {
    const links = new Map(workbook.links(of).map((l) => [cellKey(l.row, l.col), l.url]));
    cache = { workbook, sheet: of, version, links };
  }
  return cache.links;
}

/** The open sheet's links, by `row:col`, read again on each change. */
export function useLinks() {
  return linksOf(useEditor());
}

/** Whether the selection is one cell: a cell, or a merged cell. */
export function isOneCell(selection: Selection, merges: Range[]) {
  const { prior, last } = selection;
  if (prior.length > 0) return false;
  if (last.startRow === last.endRow && last.startCol === last.endCol) return true;
  return merges.some((merge) => sameRange(merge, last));
}

/**
 * Clear formatting takes off the links of the cells in the ranges, as in Sheets, but for a
 * cell whose text is its own address: Sheets shows such a cell as a link whatever its format.
 */
export function clearedLinks(editor: Editor, ranges: Range[]): Op[] {
  const inputs = new Map(editor.view.cells.map((c) => [cellKey(c.row, c.col), c.input]));
  const ops: Op[] = [];
  for (const [key, url] of linksOf(editor)) {
    const [row = 0, col = 0] = key.split(':').map(Number);
    if (!ranges.some((range) => contains(range, row, col))) continue;
    if (typedLink(inputs.get(key) ?? '') === url) continue;
    ops.push({ type: 'setLink', sheet: editor.sheet, row, col, url: null });
  }
  return ops;
}

/** Goes to the place in the workbook a link names: its sheet, and its range selected. */
function goToPlace(editor: Editor, url: string) {
  const found = resolvePlace(editor.workbook, editor.sheets, editor.sheet, url);
  if (found === undefined) return;
  const range = found.range ?? { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
  const active = { row: range.startRow, col: range.startCol };
  const select = () => {
    // Scrolled to its first cell, then the whole range selected.
    editor.goToCell.current?.(active);
    editor.setSelection({ active, prior: [], last: range });
  };
  if (found.sheet.id === editor.sheet) {
    select();
    editor.focusGrid();
    return;
  }
  editor.openSheet(found.sheet.id);
  editor.setSelection({ active, prior: [], last: range });
  // The sheet's grid is made afresh: it scrolls once it is there.
  requestAnimationFrame(select);
}

/** Opens a link: a place in the workbook here, anything else in a new tab. */
export function followLink(editor: Editor, url: string) {
  if (url.startsWith('#')) goToPlace(editor, url);
  else window.open(hrefOf(url), '_blank', 'noopener,noreferrer');
}

export type { Cell };
