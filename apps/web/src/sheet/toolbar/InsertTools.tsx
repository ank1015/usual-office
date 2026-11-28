// Links, comments, charts, filters, tables, and the functions menu.

import { formulaShortcuts, FunctionsMenu } from '../formula/FunctionsMenu.tsx';
import { useEditor } from '../editor.tsx';
import { openLinkBox } from '../links/links.ts';
import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const insertShortcuts: Shortcut[] = [...formulaShortcuts];

export function InsertTools() {
  const editor = useEditor();
  return (
    <>
      <Tool label="Insert link" icon="link" onClick={() => openLinkBox(editor)} />
      <Tool label="Insert comment" icon="comment" />
      <Tool label="Insert chart" icon="chart" />
      <Tool label="Create a filter" icon="filter" />
      <Tool label="Convert to table" icon="table" />
      <FunctionsMenu />
    </>
  );
}
