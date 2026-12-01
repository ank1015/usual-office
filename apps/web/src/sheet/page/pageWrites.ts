// What a page changes in cells (decision 0024): `usual.setCell`, `setCells` and `clearRange`,
// and an input bound to one cell. Each names a sheet's cells (a page has none), is made only while
// the person viewing the page has just clicked or typed in it, and is one change, theirs.

import {
  type ComponentBinding,
  type DataRange,
  type Op,
  type SheetInfo,
  toA1,
  type Workbook,
} from '@usual-office/core';

import {
  type BridgeRequest,
  buildClearRangeOp,
  buildSetCellOp,
  buildSetCellsOps,
  MAX_WRITE_BATCH,
  resolveRangeAddress,
} from '../component/bridge.ts';
import { sheetPrefix } from '../ribbon/insert/reference.ts';

export const NOT_ACTING = 'A page changes cells only when someone clicks or types in it';
export const VIEW_ONLY = 'You can only view this file';
export const IN_EDIT_MODE = 'A page changes no cells in Edit mode';
export const TOO_FAST = 'A page changes cells at most 20 times a second';
/** How many changes a page may make in a second. */
export const WRITES_PER_SECOND = 20;

/** An input bound to a cell, changed (`data-bind`: a binding's name, or an address). */
export type SetBound = {
  kind: 'request';
  id: number;
  method: 'setBound';
  bind: string;
  input: string;
};
/** What a page asks for that changes cells. */
export type PageWrite =
  Extract<BridgeRequest, { method: 'setCell' | 'setCells' | 'clearRange' }> | SetBound;
export type PageRequest = Extract<BridgeRequest, { kind: 'request' }> | SetBound;

export function isWrite(request: PageRequest): request is PageWrite {
  return (
    request.method === 'setCell' ||
    request.method === 'setCells' ||
    request.method === 'clearRange' ||
    request.method === 'setBound'
  );
}

export type PageHost = { workbook: Workbook; sheets: SheetInfo[] };

/** The events by which a browser counts someone acting (its user activation). */
export const ACTIVATING = ['keydown', 'mousedown', 'pointerdown', 'pointerup', 'touchend'];

/**
 * When the person last acted in the app itself, outside any page's frame (whose events the app
 * does not see). A click in the app gives the app the browser's user activation as a click in a
 * page does: a page opened by a click (on its tab, on Apply) must not take it for its own.
 */
let appActed = -Infinity;
if (typeof window !== 'undefined') {
  for (const type of ACTIVATING) {
    window.addEventListener(
      type,
      (e) => {
        if (e.isTrusted) appActed = performance.now();
      },
      true,
    );
  }
}

/** How long after a click or a key in a page it may change cells, as browsers' activation lasts. */
export const ACTING_MS = 5000;

/**
 * Whether the person viewing a page has just clicked or typed in it, and not in the app since:
 * the app has the browser's user activation (which a click or key in the page's frame gives it
 * too), the frame has the keyboard, and the frame said it was acted on (`frameActed`, when its
 * trusted events came) in the last `ACTING_MS`, after the app last was. A browser that cannot say
 * is taken as no.
 */
export function actingIn(frame: HTMLIFrameElement | null, frameActed: number): boolean {
  if (!('userActivation' in navigator) || !navigator.userActivation.isActive) return false;
  if (frame === null || document.activeElement !== frame) return false;
  return frameActed > appActed && performance.now() - frameActed <= ACTING_MS;
}

/** The cells an address names: of a sheet, which it must name (a page has no cells). */
export function namedRange(host: PageHost, address: string): DataRange {
  const bang = address.lastIndexOf('!');
  if (bang === -1) {
    throw new Error(`Name the sheet, as in Sheet1!${address}: a page has no cells`);
  }
  const raw = address.slice(0, bang).trim();
  const name = /^'(.*)'$/.test(raw) ? raw.slice(1, -1).replaceAll("''", "'") : raw;
  const tab = host.sheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (tab !== undefined && tab.kind !== 'sheet') {
    throw new Error(`${tab.name} is a page, which has no cells: name a sheet`);
  }
  return resolveRangeAddress({ ...host, sheet: '' }, address);
}

/** Why a page's change is refused now, if it is. */
export function refusal(now: {
  edit: boolean;
  viewOnly: boolean;
  /** Whether the person has just clicked or typed (the browser's user activation). */
  acting: boolean;
}): string | undefined {
  if (now.viewOnly) return VIEW_ONLY;
  if (now.edit) return IN_EDIT_MODE;
  if (!now.acting) return NOT_ACTING;
  return undefined;
}

/** The cells a binding or an address shows, as `data-bind` names them. */
export function boundRange(
  host: PageHost,
  bindings: readonly ComponentBinding[],
  bind: string,
): DataRange {
  if (bind.includes('!')) return namedRange(host, bind);
  const binding = bindings.find((b) => b.name === bind);
  if (binding === undefined) throw new Error(`No binding is named "${bind}"`);
  return binding.source;
}

/** The operations of a page's change, as one change, and the cells it changes. */
export function writeOps(
  host: PageHost,
  bindings: readonly ComponentBinding[],
  request: PageWrite,
): { ops: Op[]; changed: DataRange[] } {
  // Every address is checked as a page's, then made an operation as a component's is.
  const on = { ...host, sheet: '' };
  switch (request.method) {
    case 'setCell': {
      const changed = namedRange(host, request.address);
      return { ops: [buildSetCellOp(on, request.address, request.input)], changed: [changed] };
    }
    case 'setCells': {
      if (request.edits.length > MAX_WRITE_BATCH) {
        throw new Error(`At most ${MAX_WRITE_BATCH} cells can be written in one batch`);
      }
      const changed = request.edits.map((e) => namedRange(host, e.cell));
      return { ops: buildSetCellsOps(on, request.edits), changed };
    }
    case 'clearRange': {
      const changed = namedRange(host, request.address);
      return { ops: [buildClearRangeOp(on, request.address)], changed: [changed] };
    }
    case 'setBound': {
      const source = boundRange(host, bindings, request.bind);
      const { range } = source;
      if (range.startRow !== range.endRow || range.startCol !== range.endCol) {
        throw new Error(`"${request.bind}" is more than one cell: an input changes only one`);
      }
      const op: Op = {
        type: 'setCell',
        sheet: source.sheet,
        row: range.startRow,
        col: range.startCol,
        input: request.input,
      };
      return { ops: [op], changed: [source] };
    }
  }
}

/** A range as a page names it: `Sheet1!B2:C9`, the sheet's name quoted when it needs to be. */
export function rangeText(sheets: readonly SheetInfo[], source: DataRange): string {
  const { range } = source;
  const name = sheets.find((s) => s.id === source.sheet)?.name;
  const one = range.startRow === range.endRow && range.startCol === range.endCol;
  const cells = one
    ? toA1(range.startRow, range.startCol)
    : `${toA1(range.startRow, range.startCol)}:${toA1(range.endRow, range.endCol)}`;
  return name === undefined ? `#REF!${cells}` : `${sheetPrefix(name)}!${cells}`;
}
