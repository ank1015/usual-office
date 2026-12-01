// A server file's history, as the server gives it and the app shows it (Review → Show Changes):
// each change the file's room has placed, who made it and when, and what it did, in words and,
// for cells, from what to what. The room writes a change's summary when it places it, from what
// the engine says it changed and reverses (decision 0012), and writes those of changes placed
// before summaries existed the first time they are asked for.
//
//   GET /api/files/:id/history?before=<seq>&limit=<n>&sheet=<sheet id>&range=<A1 address>
//
// Anyone who may open the file may read its history. Entries come newest first, at most `limit`
// (default 50, at most 200), placed before `before` (default: after the head, so the newest).
// With `sheet`, only the entries that changed that sheet; with `range` too (`B2`, `A1:D30`),
// only those that changed a cell in it, by the cells' places when the change was made. Undo and
// restoring a version are changes too, and are listed.
//
// This file is the only definition of these types: the server (apps/server) and the app both
// use them.

import type { Author } from '../wasm/usual_wasm.js';

/** One cell a change set, before and after. */
export type CellChange = {
  /** Its address when the change was made, as `B2`. */
  address: string;
  /** What was typed in it (a formula as written), and what it showed; "" for empty. */
  before: { input: string; display: string };
  after: { input: string; display: string };
};

/** What a change did, in parts: most changes have one. */
export type SummaryItem =
  /** Cells whose inputs changed: typed, cleared, pasted, filled, sorted… */
  | {
      kind: 'cells';
      sheet: string;
      /** The sheet's name when the change was made. */
      sheetName: string;
      /** The range the changed cells are in, as `A1:D30` (one cell: `B2`). */
      range: string;
      /** How many cells changed. */
      count: number;
      /** The changed cells, in reading order, at most 20: the rest are counted only. */
      cells: CellChange[];
    }
  /** Anything else, said in words, as Excel's Show Changes does. */
  | {
      kind: 'other';
      /** The sheet it was on, if one. */
      sheet?: string | undefined;
      sheetName?: string | undefined;
      /** As "Inserted 3 rows at row 5", "Formatted A1:D1", "Renamed the sheet to Data". */
      text: string;
    };

export type HistoryEntry = {
  seq: number;
  /** The envelope's ID. */
  id: string;
  /** When the room placed it: milliseconds since 1970. */
  at: number;
  /** Who it is credited to: a person, a guest, or an agent for a person. */
  author: Author;
  items: SummaryItem[];
  /** It undid an earlier change (by its reverses), or restored a version. */
  undo?: boolean | undefined;
  restore?: boolean | undefined;
};

export type HistoryPage = {
  /** The file's head: the newest change's `seq`. */
  head: number;
  entries: HistoryEntry[];
  /** There are older entries: ask again with `before` = the last entry's `seq`. */
  more: boolean;
};
