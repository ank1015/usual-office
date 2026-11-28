// The bottom bar: adding sheets, the list of all sheets, the tabs, and the selection's summary.

import { useState } from 'react';

import { type Editor, useEditor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { SheetIcon } from '../SheetIcon.tsx';
import { AllSheets } from './AllSheets.tsx';
import { DeleteSheetDialog } from './DeleteSheetDialog.tsx';
import { SelectionSummary, type Statistic } from './SelectionSummary.tsx';
import { SheetTabs } from './SheetTabs.tsx';

/** Opens the shown sheet after the open one (before it, with `step` −1), if there is one. */
function stepSheet(editor: Editor, step: 1 | -1) {
  const shown = editor.sheets.filter((s) => !s.hidden);
  const next = shown[shown.findIndex((s) => s.id === editor.sheet) + step];
  if (next !== undefined) editor.openSheet(next.id);
}

export const bottomShortcuts: Shortcut[] = [
  { keys: ['alt+arrowdown', 'mod+shift+pagedown'], run: (editor) => stepSheet(editor, 1) },
  { keys: ['alt+arrowup', 'mod+shift+pageup'], run: (editor) => stepSheet(editor, -1) },
];

export function BottomBar() {
  const editor = useEditor();
  const { workbook, error } = editor;
  const [deleting, setDeleting] = useState<string>();
  // Kept while the editor is open, as Sheets keeps it.
  const [statistic, setStatistic] = useState<Statistic>('sum');

  function addSheet() {
    const names = new Set(workbook.sheets().map(({ name }) => name.toLowerCase()));
    let n = 1;
    while (names.has(`sheet${n}`)) n++;
    editor.apply({ type: 'addSheet', id: crypto.randomUUID(), name: `Sheet${n}` });
  }

  return (
    <footer className="sheet-footer">
      <div className="sheet-bottom">
        {/* Taking the focus on press finishes a rename before the sheet is added. */}
        <button type="button" className="sheet-tool" aria-label="Add sheet" onClick={addSheet}>
          <SheetIcon name="plus" />
        </button>
        <AllSheets />
        <SheetTabs onDelete={setDeleting} />
        <SelectionSummary chosen={statistic} onChoose={setStatistic} />
      </div>
      {deleting === undefined ? null : (
        <DeleteSheetDialog sheet={deleting} onClosed={() => setDeleting(undefined)} />
      )}
      {error === undefined ? null : (
        <p role="alert" className="error sheet-error">
          {error.message}
        </p>
      )}
    </footer>
  );
}
