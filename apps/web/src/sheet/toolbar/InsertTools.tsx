// Links, comments, charts, filters, tables, and the functions menu.

import { formulaShortcuts, FunctionsMenu } from '../formula/FunctionsMenu.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { convertToTable } from '../table/tableActions.ts';
import { useEditor } from '../editor.tsx';
import { Tool } from './tools.tsx';

export const insertShortcuts: Shortcut[] = [...formulaShortcuts];

export function InsertTools() {
  const editor = useEditor();
  return (
    <>
      <Tool label="Insert link" icon="link" />
      <Tool label="Insert comment" icon="comment" />
      <Tool label="Insert chart" icon="chart" />
      <Tool label="Create a filter" icon="filter" />
      <Tool label="Convert to table" icon="table" onClick={() => convertToTable(editor)} />
      <FunctionsMenu />
    </>
  );
}
