// Links, comments, charts, filters, tables, and the functions menu.

import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const insertShortcuts: Shortcut[] = [];

export function InsertTools() {
  return (
    <>
      <Tool label="Insert link" icon="link" />
      <Tool label="Insert comment" icon="comment" />
      <Tool label="Insert chart" icon="chart" />
      <Tool label="Create a filter" icon="filter" />
      <Tool label="Convert to table" icon="table" />
      <Tool label="Functions" icon="sigma" caret />
    </>
  );
}
