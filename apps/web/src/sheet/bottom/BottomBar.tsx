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
  const { workbook, error, zoom, setZoom, focusGrid } = editor;
  const [deleting, setDeleting] = useState<string>();
  // Kept while the editor is open, as Sheets keeps it.
  const [statistic, setStatistic] = useState<Statistic>('sum');

  const visible = editor.sheets.filter((sheet) => !sheet.hidden);
  const active = visible.findIndex((sheet) => sheet.id === editor.sheet);
  const percent = Math.round(zoom * 100);
  function changeZoom(next: number) {
    setZoom(Math.min(200, Math.max(25, next)) / 100);
    focusGrid();
  }

  function addSheet() {
    const names = new Set(workbook.sheets().map(({ name }) => name.toLowerCase()));
    let n = 1;
    while (names.has(`sheet${n}`)) n++;
    editor.apply({ type: 'addSheet', id: crypto.randomUUID(), name: `Sheet${n}` });
  }

  return (
    <footer className="sheet-footer">
      <div className="sheet-bottom">
        <button
          type="button"
          className="sheet-tool sheet-step"
          aria-label="Previous sheet"
          disabled={active <= 0}
          onClick={() => stepSheet(editor, -1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="sheet-tool sheet-step"
          aria-label="Next sheet"
          disabled={active >= visible.length - 1}
          onClick={() => stepSheet(editor, 1)}
        >
          ›
        </button>
        {/* Taking the focus on press finishes a rename before the sheet is added. */}
        <button type="button" className="sheet-tool" aria-label="Add sheet" onClick={addSheet}>
          <SheetIcon name="plus" />
        </button>
        <AllSheets />
        <SheetTabs onDelete={setDeleting} />
      </div>
      <div className="workbook-status" role="group" aria-label="Workbook status">
        <span>Ready</span>
        <span className="status-spacer" />
        <SelectionSummary chosen={statistic} onChoose={setStatistic} />
        <div className="status-zoom">
          <button
            type="button"
            className="sheet-tool"
            aria-label="Zoom out"
            onClick={() => changeZoom(percent - 10)}
            disabled={percent <= 25}
          >
            <SheetIcon name="minus" size={14} />
          </button>
          <input
            type="range"
            aria-label="Zoom level"
            min={25}
            max={200}
            value={percent}
            onChange={(event) => setZoom(Number(event.target.value) / 100)}
          />
          <button
            type="button"
            className="sheet-tool"
            aria-label="Zoom in"
            onClick={() => changeZoom(percent + 10)}
            disabled={percent >= 200}
          >
            <SheetIcon name="plus" size={14} />
          </button>
          <span className="status-zoom-value">{percent}%</span>
        </div>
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
