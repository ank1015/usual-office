// Links, comments, charts, filters, tables, and the functions menu.

import { FilterTool } from '../filter/FilterTool.tsx';
import { filterShortcuts } from '../filter/sheetFilter.ts';
import { formulaShortcuts, FunctionsMenu } from '../formula/FunctionsMenu.tsx';
import { CommentTool } from '../comments/CommentTool.tsx';
import { useEditor } from '../editor.tsx';
import { openLinkBox } from '../links/links.ts';
import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const insertShortcuts: Shortcut[] = [...formulaShortcuts, ...filterShortcuts];

export function InsertTools() {
  const editor = useEditor();
  return (
    <>
      <Tool label="Insert link" icon="link" onClick={() => openLinkBox(editor)} />
      <CommentTool />
      <Tool label="Insert chart" icon="chart" />
      <FilterTool />
      <Tool label="Convert to table" icon="table" />
      <FunctionsMenu />
    </>
  );
}
