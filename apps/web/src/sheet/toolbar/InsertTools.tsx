// Links, comments, charts, filters, tables, and the functions menu.

import { FilterTool } from '../filter/FilterTool.tsx';
import { filterShortcuts } from '../filter/sheetFilter.ts';
import { insertChart } from '../chart/insertChart.ts';
import { useEditor } from '../editor.tsx';
import { formulaShortcuts, FunctionsMenu } from '../formula/FunctionsMenu.tsx';
import { CommentTool } from '../comments/CommentTool.tsx';
import { openLinkBox } from '../links/links.ts';
import type { Shortcut } from '../shortcuts.ts';
import { canConvertToTable, convertToTable } from '../table/tableActions.ts';
import { Tool } from './tools.tsx';

export const insertShortcuts: Shortcut[] = [...formulaShortcuts, ...filterShortcuts];

export function InsertTools() {
  const editor = useEditor();
  return (
    <>
      <Tool label="Insert link" icon="link" onClick={() => openLinkBox(editor)} />
      <CommentTool />
      <Tool label="Insert chart" icon="chart" onClick={() => insertChart(editor)} />
      <FilterTool />
      <Tool
        label="Convert to table"
        icon="table"
        disabled={!canConvertToTable(editor)}
        onClick={() => convertToTable(editor)}
      />
      <FunctionsMenu />
    </>
  );
}
