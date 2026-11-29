// The editor's state, shared by everything in the spreadsheet editor: the workbook, the open
// sheet, the selection, and the history of changes. Each feature reads it with `useEditor()`
// and changes the workbook only through `apply`, so that every change can be undone, is saved,
// and is shown.

import {
  type CellRef,
  type CellView,
  type Op,
  type Range,
  type SheetInfo,
  type SheetLayout,
  CoreError,
  Workbook,
} from '@usual-office/core';
import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { EditStore } from './formula/editStore.ts';
import { type Selection, single } from './gridSelection.ts';
import { CellBorders, CellFormats, usedEnd } from './sheetData.ts';
import { growTables } from './table/tableActions.ts';

/** How many changes can be undone. */
const HISTORY = 100;
/** How often the engine's clock is moved on. */
const TICK_MS = 60_000;

/** An operation the engine refused: its error's code (`CoreError`) and message. */
type Refusal = { operation: Op['type']; message: string; code?: string };
type Snapshot = { json: string; sheet: string };

/** What the open sheet holds, read once per change. */
export type SheetView = {
  layout: SheetLayout;
  cells: CellView[];
  /** The cells' set format attributes, by cell or as the engine's rectangles. */
  formats: CellFormats;
  borders: CellBorders;
  merges: Range[];
  /** The last row and column with anything in them, as Excel's used range; none when empty. */
  used: CellRef | undefined;
};

export type Editor = {
  /** The workbook. Read it freely; change it only with `apply`. */
  workbook: Workbook;
  /** The open sheet's ID. */
  sheet: string;
  sheets: SheetInfo[];
  /** What the open sheet holds, as of the last change. */
  view: SheetView;
  /** Counts changes, undos and redos: a new value means the workbook changed. */
  version: number;
  selection: Selection;
  setSelection: (selection: Selection) => void;
  /** The selection's ranges, the last one last. */
  ranges: Range[];
  /**
   * Applies operations as one change: all of them, or (one refused) none, with the refusal
   * shown. The change is saved, and undone as one. Returns whether it was applied.
   */
  apply: (ops: Op | Op[]) => boolean;
  undo: () => void;
  redo: () => void;
  /**
   * Makes a whole workbook file the workbook (an earlier version of it), as one change: saved,
   * and undone as one, as undo itself replaces the workbook. The engine has no operation that
   * replaces a workbook; this is the one other way it changes, and only by its own file.
   */
  restore: (json: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Opens a sheet: its A1 selected, the keyboard on its cells. */
  openSheet: (sheet: string) => void;
  /** Gives the keyboard back to the cells. */
  focusGrid: () => void;
  /** The scale the grid is drawn at (1 is 100%): this person's, not the file's. */
  zoom: number;
  setZoom: (zoom: number) => void;
  /** The formula bar's input, which holds the keyboard while the cells have it. */
  cellInput: RefObject<HTMLTextAreaElement | null>;
  /** Selects a cell of the open sheet and scrolls it into view. Set by the grid. */
  goToCell: RefObject<((at: CellRef) => void) | null>;
  /** Counts sheet openings: the grid starts afresh on each. */
  opening: number;
  error: Refusal | undefined;
  setError: (error: Refusal | undefined) => void;
  /** Where the grid's right-click menu is open, in window pixels; `undefined` when closed. */
  contextMenu: { x: number; y: number } | undefined;
  setContextMenu: (at: { x: number; y: number } | undefined) => void;
  /** The edit of a cell under way, if any: see `formula/editStore.ts`. */
  edit: EditStore;
  /** Whether cells with formulas show their formulas instead of their values. */
  showFormulas: boolean;
  setShowFormulas: (shown: boolean) => void;
};

export const EditorContext = createContext<Editor | null>(null);

export function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (editor === null) throw new Error('useEditor is for the spreadsheet editor only.');
  return editor;
}

export const cellKey = (row: number, col: number) => `${row}:${col}`;

/** `version` is only for memoizing: the same workbook reads differently after a change. */
function readView(workbook: Workbook, sheet: string, _version: number): SheetView {
  const cells = workbook.cells(sheet);
  const regions = workbook.formatRegions(sheet);
  const merges = workbook.merges(sheet);
  return {
    layout: workbook.layout(sheet),
    cells,
    formats: new CellFormats(regions),
    borders: new CellBorders(workbook.borderRegions(sheet)),
    merges,
    used: usedEnd(cells, regions, merges),
  };
}

function firstShown(sheets: SheetInfo[]) {
  return (sheets.find((s) => !s.hidden) ?? sheets[0])?.id ?? '';
}

/**
 * The editor's state for a workbook. `onChange` is given the workbook's file after each
 * change, to save it.
 */
export function useEditorState(initial: Workbook, onChange: (json: string) => void): Editor {
  // The workbook is changed in place by `apply`; `version` says when. Undo and redo replace it.
  const [book, setBook] = useState(initial);
  // The workbook's file as of the last change, read only in handlers: two changes in one event
  // each see the one before.
  const snapshot = useRef<string>(null);
  const [history, setHistory] = useState<{ undos: Snapshot[]; redos: Snapshot[] }>({
    undos: [],
    redos: [],
  });
  const cellInput = useRef<HTMLTextAreaElement>(null);
  const goToCell = useRef<(at: CellRef) => void>(null);
  const [sheets, setSheets] = useState(() => initial.sheets());
  const [sheet, setSheet] = useState(() => firstShown(sheets));
  const [version, setVersion] = useState(0);
  const [opening, setOpening] = useState(0);
  const [selection, setSelection] = useState(() => single({ row: 0, col: 0 }));
  const [error, setError] = useState<Refusal>();
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number }>();
  const [zoom, setZoom] = useState(1);
  const [edit] = useState(() => new EditStore());
  const [showFormulas, setShowFormulas] = useState(false);

  // A workbook made by undo or redo is this editor's to free; the first is its page's.
  useEffect(
    () => () => {
      if (book !== initial) book.free();
    },
    [book, initial],
  );

  // The engine has no clock: it is moved on each minute, so that `TODAY()` and the filters by
  // date follow the date while the sheet is open. It works nothing out unless the date changed.
  useEffect(() => {
    const timer = setInterval(() => {
      if (book.tick()) setVersion((v) => v + 1);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [book]);

  const view = useMemo(() => readView(book, sheet, version), [book, sheet, version]);

  function focusGrid() {
    cellInput.current?.focus({ preventScroll: true });
  }

  function openSheet(id: string) {
    setSheet(id);
    setSelection(single({ row: 0, col: 0 }));
    // A fresh grid selects A1 and takes focus, even when reopening the current tab.
    setOpening((n) => n + 1);
  }

  /** After the workbook changed: save it, re-read it, and keep the open sheet one that exists. */
  function changed(workbook: Workbook, ops: Op[], onSheet: string) {
    const json = workbook.toJson();
    snapshot.current = json;
    onChange(json);
    const now = workbook.sheets();
    setSheets(now);
    setVersion((v) => v + 1);
    const added = ops.findLast((op) => op.type === 'addSheet' || op.type === 'duplicateSheet');
    if (added !== undefined) {
      openSheet(added.id);
    } else if (!now.some((s) => s.id === onSheet && !s.hidden)) {
      openSheet(firstShown(now));
    } else {
      const { rowCount, columnCount } =
        onSheet !== sheet ||
        ops.length === 0 ||
        ops.some(
          ({ type }) =>
            type === 'setSheetSize' || type === 'deleteRows' || type === 'deleteColumns',
        )
          ? workbook.layout(onSheet)
          : view.layout;
      if (
        [...selection.prior, selection.last].some(
          ({ endRow, endCol }) => endRow >= rowCount || endCol >= columnCount,
        )
      ) {
        openSheet(onSheet);
      } else if (onSheet !== sheet) {
        setSheet(onSheet);
      }
    }
  }

  function apply(input: Op | Op[]): boolean {
    if (Array.isArray(input) && input.length === 0) return true;
    // A table grows when typed directly below or right of it.
    const ops = growTables(book, Array.isArray(input) ? input : [input]);
    const before = (snapshot.current ??= book.toJson());
    let done = 0;
    try {
      for (const op of ops) {
        book.apply(op);
        done++;
      }
    } catch (e) {
      // All or nothing: what the first operations did is undone.
      if (done > 0) setBook(Workbook.fromJson(before));
      const op = ops[done];
      setError({
        operation: op?.type ?? 'setCell',
        message: e instanceof Error ? e.message : String(e),
        ...(e instanceof CoreError ? { code: e.code } : {}),
      });
      return false;
    }
    // Clicking Add sheet can submit a rename first. A successful add must not hide its refusal.
    setError((previous) =>
      ops.some((op) => op.type === 'addSheet') && previous?.operation === 'renameSheet'
        ? previous
        : undefined,
    );
    setHistory(({ undos }) => ({
      undos: [...undos, { json: before, sheet }].slice(-HISTORY),
      redos: [],
    }));
    changed(book, ops, sheet);
    return true;
  }

  function travel(direction: 'undo' | 'redo') {
    const from = direction === 'undo' ? history.undos : history.redos;
    const entry = from.at(-1);
    if (entry === undefined) return;
    const back = { json: (snapshot.current ??= book.toJson()), sheet };
    setHistory(({ undos, redos }) =>
      direction === 'undo'
        ? { undos: undos.slice(0, -1), redos: [...redos, back] }
        : { undos: [...undos, back], redos: redos.slice(0, -1) },
    );
    const next = Workbook.fromJson(entry.json);
    setBook(next);
    setError(undefined);
    // Back on the sheet the change was made on, when it is still there.
    changed(next, [], entry.sheet);
    focusGrid();
  }

  function restore(json: string) {
    const next = Workbook.fromJson(json);
    const back = { json: (snapshot.current ??= book.toJson()), sheet };
    setHistory(({ undos }) => ({ undos: [...undos, back].slice(-HISTORY), redos: [] }));
    setBook(next);
    setError(undefined);
    changed(next, [], sheet);
    focusGrid();
  }

  return {
    workbook: book,
    sheet,
    sheets,
    view,
    version,
    selection,
    setSelection,
    ranges: [...selection.prior, selection.last],
    apply,
    undo: () => travel('undo'),
    redo: () => travel('redo'),
    restore,
    canUndo: history.undos.length > 0,
    canRedo: history.redos.length > 0,
    openSheet,
    focusGrid,
    zoom,
    setZoom,
    cellInput,
    goToCell,
    opening,
    error,
    setError,
    contextMenu,
    setContextMenu,
    edit,
    showFormulas,
    setShowFormulas,
  };
}
