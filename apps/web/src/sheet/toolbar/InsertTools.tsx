// Links, comments, charts, filters, tables, and the functions menu.

import { FilterTool } from '../filter/FilterTool.tsx';
import { filterShortcuts } from '../filter/sheetFilter.ts';
import { formulaShortcuts, FunctionsMenu } from '../formula/FunctionsMenu.tsx';
import { CommentTool } from '../comments/CommentTool.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const insertShortcuts: Shortcut[] = [...formulaShortcuts, ...filterShortcuts];

export function InsertTools() {
  return (
    <>
      <Tool label="Insert link" icon="link" />
      <CommentTool />
      <Tool label="Insert chart" icon="chart" />
      <FilterTool />
      <Tool label="Convert to table" icon="table" />
      <FunctionsMenu />
    </>
  );
}
