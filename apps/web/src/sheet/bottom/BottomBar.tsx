// The bottom bar: adding sheets, the list of all sheets, the tabs, and the selection's summary.

import { useEditor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { SheetTabs } from './SheetTabs.tsx';

export const bottomShortcuts: Shortcut[] = [];

export function BottomBar() {
  const editor = useEditor();
  const { workbook, sheets, sheet, error } = editor;

  function addSheet() {
    const names = new Set(workbook.sheets().map(({ name }) => name.toLowerCase()));
    let n = 1;
    while (names.has(`sheet${n}`)) n++;
    editor.apply({ type: 'addSheet', id: crypto.randomUUID(), name: `Sheet${n}` });
  }

  return (
    <footer className="sheet-footer">
      <SheetTabs
        sheets={sheets}
        active={sheet}
        onOpen={editor.openSheet}
        onAdd={addSheet}
        onRename={(sheetId, name) => editor.apply({ type: 'renameSheet', sheet: sheetId, name })}
        focusGrid={editor.focusGrid}
      />
      {error === undefined ? null : (
        <p role="alert" className="error sheet-error">
          {error.message}
        </p>
      )}
    </footer>
  );
}
