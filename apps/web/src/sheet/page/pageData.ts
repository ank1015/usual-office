// What the Data pane shows that the file does not hold (decision 0024): whether it is open, and
// what each running page read and changed since it started, which its frame says here.

import type { DataRange } from '@usual-office/core';
import { useSyncExternalStore } from 'react';

/** Ranges a page read or changed: its scripts' `getRange`, `getCell`, `getBinding`, or a change. */
export type Activity = {
  /** Unique, as a key of the list. */
  key: number;
  sources: DataRange[];
  /** Read by its binding's name. */
  binding?: string;
};

type Seen = { reads: Activity[]; changes: Activity[] };

/** How many of each are kept: the most recent. */
const KEPT = 50;
const NONE: Seen = { reads: [], changes: [] };

type DataView = {
  open: boolean;
  /** Counts "Add Binding"s: each puts the keyboard in the new binding's name. */
  adding: number;
};

let view: DataView = { open: false, adding: 0 };
let seen = new Map<string, Seen>();
let next = 1;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changed() {
  for (const listener of listeners) listener();
}

export function setDataPane(open: boolean) {
  view = { ...view, open };
  changed();
}

/** Opens the Data pane at a new binding. */
export function addBinding() {
  view = { open: true, adding: view.adding + 1 };
  changed();
}

export function useDataPane(): DataView {
  return useSyncExternalStore(subscribe, () => view);
}

/** A page started (again): nothing read or changed yet. */
export function pageStarted(page: string) {
  if (!seen.has(page)) return;
  seen = new Map(seen);
  seen.delete(page);
  changed();
}

const sameRead = (a: Activity, b: Omit<Activity, 'key'>) =>
  a.binding === b.binding && JSON.stringify(a.sources) === JSON.stringify(b.sources);

/** A page's script read a range: first in the list, once. */
export function pageRead(page: string, source: DataRange, binding?: string) {
  const now = seen.get(page) ?? NONE;
  const read = { sources: [source], ...(binding === undefined ? {} : { binding }) };
  if (now.reads[0] !== undefined && sameRead(now.reads[0], read)) return;
  const reads = [{ key: next++, ...read }, ...now.reads.filter((r) => !sameRead(r, read))];
  seen = new Map(seen).set(page, { ...now, reads: reads.slice(0, KEPT) });
  changed();
}

/** A page changed cells, as one change. */
export function pageChanged(page: string, sources: DataRange[]) {
  const now = seen.get(page) ?? NONE;
  const changes = [{ key: next++, sources }, ...now.changes].slice(0, KEPT);
  seen = new Map(seen).set(page, { ...now, changes });
  changed();
}

/** What a page read and changed since it started, most recent first. */
export function pageActivity(page: string): Seen {
  return seen.get(page) ?? NONE;
}

export function usePageActivity(page: string): Seen {
  return useSyncExternalStore(subscribe, () => pageActivity(page));
}

/** As a workbook opens. */
export function resetPageData() {
  view = { open: false, adding: 0 };
  seen = new Map();
}
