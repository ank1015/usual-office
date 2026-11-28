// Links, comments, charts, filters, tables, and the functions menu.

import { formulaShortcuts, FunctionsMenu } from '../formula/FunctionsMenu.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const insertShortcuts: Shortcut[] = [...formulaShortcuts];

export function InsertTools() {
  return (
    <>
      <Tool label="Insert link" icon="link" />
      <Tool label="Insert comment" icon="comment" />
      <Tool label="Insert chart" icon="chart" />
      <Tool label="Create a filter" icon="filter" />
      <Tool label="Convert to table" icon="table" />
      <FunctionsMenu />
    </>
  );
}
