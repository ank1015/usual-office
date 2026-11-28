// Search, undo and redo, print, paint format, zoom.

import { useEditor } from '../editor.tsx';
import { openPanel } from '../panels.ts';
import type { Shortcut } from '../shortcuts.ts';
import { PaintFormatTool } from './PaintFormatTool.tsx';
import { Tool } from './tools.tsx';

export const historyShortcuts: Shortcut[] = [
  { keys: 'mod+z', run: (editor) => editor.undo() },
  { keys: ['mod+shift+z', 'mod+y'], run: (editor) => editor.redo() },
];

export function HistoryTools() {
  const editor = useEditor();
  return (
    <>
      <Tool label="Search" icon="search" onClick={() => openPanel('find')} />
      <Tool label="Undo" icon="undo" disabled={!editor.canUndo} onClick={editor.undo} />
      <Tool label="Redo" icon="redo" disabled={!editor.canRedo} onClick={editor.redo} />
      <Tool label="Print" icon="print" onClick={() => openPanel('print')} />
      <PaintFormatTool />
      <Tool label="Zoom" className="zoom-tool" caret>
        100%
      </Tool>
    </>
  );
}
