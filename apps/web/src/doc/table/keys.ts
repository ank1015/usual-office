import { lineBounds } from '../dom.ts';
import { type DocIndex, type DocSelection, type Place } from '../model.ts';
import { addRow, cellCaret } from './commands.ts';
import type { Edit } from '../edits.ts';

function onEdgeLine(root: HTMLElement | null, place: Place, up: boolean) {
  const dom = root?.ownerDocument.getSelection();
  if (!dom?.focusNode) return false;
  const holder = dom.focusNode instanceof Element ? dom.focusNode : dom.focusNode.parentElement;
  const piece = holder?.closest<HTMLElement>('p[data-p]');
  if (!piece || piece.dataset['p'] !== place.paragraph) return false;
  const range = new Range();
  range.setStart(dom.focusNode, dom.focusOffset);
  range.collapse(true);
  const rect = range.getClientRects()[0];
  if (!rect) return true;
  const bounds = lineBounds(
    piece,
    piece.offsetWidth ? piece.getBoundingClientRect().width / piece.offsetWidth : 1,
  );
  const middle = (rect.bottom + rect.top) / 2;
  return up ? middle <= (bounds[1] ?? middle) : middle >= (bounds.at(-2) ?? middle);
}

export function tableKey(
  index: DocIndex,
  at: DocSelection,
  sheet: string,
  e: KeyboardEvent,
  root: HTMLElement | null,
): Edit | Place | undefined {
  const { key } = e;
  if (key !== 'Tab' && !key.startsWith('Arrow')) return;
  const here = index.cells.get(at.focus.paragraph);
  if (!here) return;
  const { grid, position } = here;
  const back = key === 'Tab' ? e.shiftKey : key === 'ArrowLeft' || key === 'ArrowUp';
  const vertical = key === 'ArrowUp' || key === 'ArrowDown';
  if (key !== 'Tab') {
    const edge = cellCaret(position.cell, !back).focus;
    if (at.focus.paragraph !== edge.paragraph) return;
    if (vertical ? !onEdgeLine(root, at.focus, back) : at.focus.at !== edge.at) return;
  }
  const target = vertical
    ? grid.at(back ? position.row - 1 : position.bottom, position.col)
    : grid.cells[grid.cells.indexOf(position) + (back ? -1 : 1)];
  if (target) {
    const p = cellCaret(target.cell, key === 'ArrowLeft' || key === 'ArrowUp').focus;
    if (vertical) p.at = index.clamp({ ...p, at: at.focus.at }).at;
    return p;
  }
  if (key === 'Tab') return back ? at.focus : addRow(grid, grid.table.rows.length, sheet, 0);
  return undefined;
}
