// The sheet bar (‹ › to scroll the tabs, ☰ all sheets, the tabs, + add a sheet) and, under it,
// Excel's status bar: Workbook Statistics on the left; the selection's statistics, the zoom and
// full screen on the right.

import { useEffect, useState } from 'react';

import { type Editor, useEditor } from '../editor.tsx';
import { openDialog } from '../ribbon/controls.tsx';
import { Icon } from '../ribbon/Icon.tsx';
import { Dropdown, MenuEntries, useDropdown } from '../ribbon/menu.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { AllSheets } from './AllSheets.tsx';
import { DeleteSheetDialog } from './DeleteSheetDialog.tsx';
import { SelectionSummary } from './SelectionSummary.tsx';
import { SheetTabs } from './SheetTabs.tsx';
import { WorkbookStatistics } from './WorkbookStatistics.tsx';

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

/** The zoom menu's choices. */
const ZOOMS = [50, 75, 90, 100, 125, 150, 200];

function useFullScreen() {
  const [on, setOn] = useState(() => document.fullscreenElement !== null);
  useEffect(() => {
    const sync = () => setOn(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  return on;
}

export function BottomBar() {
  const editor = useEditor();
  const { workbook, error, zoom, setZoom, focusGrid } = editor;
  const [deleting, setDeleting] = useState<string>();
  const zoomMenu = useDropdown();
  const fullScreen = useFullScreen();

  const visible = editor.sheets.filter((sheet) => !sheet.hidden);
  const active = visible.findIndex((sheet) => sheet.id === editor.sheet);
  const percent = Math.round(zoom * 100);
  function changeZoom(next: number) {
    setZoom(Math.min(400, Math.max(10, next)) / 100);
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
      <div className="sheet-bottom x-sheet-bar">
        <button
          type="button"
          className="x-bar-button sheet-step"
          aria-label="Previous sheet"
          data-tip="Previous sheet"
          disabled={active <= 0}
          onClick={() => stepSheet(editor, -1)}
        >
          <Icon icon="chevron-left" size={16} />
        </button>
        <button
          type="button"
          className="x-bar-button sheet-step"
          aria-label="Next sheet"
          data-tip="Next sheet"
          disabled={active >= visible.length - 1}
          onClick={() => stepSheet(editor, 1)}
        >
          <Icon icon="chevron-right" size={16} />
        </button>
        <AllSheets />
        <SheetTabs onDelete={setDeleting} />
        {/* Taking the focus on press finishes a rename before the sheet is added. */}
        <button
          type="button"
          className="x-bar-button"
          aria-label="Add sheet"
          data-tip="Add sheet"
          // On the press: a rename under way finishes first (its box leaving moves this button).
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
            addSheet();
          }}
          onClick={(e) => {
            if (e.detail === 0) addSheet();
          }}
        >
          <Icon icon="add" size={16} />
        </button>
      </div>
      <div className="workbook-status x-status-bar" role="group" aria-label="Workbook status">
        <button
          type="button"
          className="x-status-button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => openDialog((close) => <WorkbookStatistics close={close} />)}
        >
          Workbook Statistics
        </button>
        <span className="status-spacer" />
        <SelectionSummary />
        <div className="status-zoom x-zoom" role="group" aria-label="Zoom">
          <button
            type="button"
            className="x-bar-button"
            aria-label="Zoom out"
            data-tip="Zoom Out"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => changeZoom(percent - 10)}
            disabled={percent <= 10}
          >
            <Icon icon="subtract" size={16} />
          </button>
          <button
            type="button"
            className="x-zoom-box"
            aria-label="Zoom"
            aria-haspopup="menu"
            aria-expanded={zoomMenu.open}
            data-tip="Zoom"
            onPointerDown={(e) => e.preventDefault()}
            onClick={(e) => zoomMenu.toggle(e.currentTarget)}
          >
            <span className="status-zoom-value">{percent}%</span>
            <Icon icon="chevron-down" size={12} />
          </button>
          <Dropdown state={zoomMenu} label="Zoom">
            {() => (
              <MenuEntries
                entries={ZOOMS.map((z) => ({
                  label: `${z}%`,
                  checked: z === percent,
                  run: () => changeZoom(z),
                }))}
              />
            )}
          </Dropdown>
          <button
            type="button"
            className="x-bar-button"
            aria-label="Zoom in"
            data-tip="Zoom In"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => changeZoom(percent + 10)}
            disabled={percent >= 400}
          >
            <Icon icon="add" size={16} />
          </button>
        </div>
        <button
          type="button"
          className="x-bar-button"
          aria-label={fullScreen ? 'Exit Full Screen' : 'Full Screen'}
          aria-pressed={fullScreen}
          data-tip={fullScreen ? 'Exit Full Screen' : 'Full Screen'}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            if (document.fullscreenElement !== null) void document.exitFullscreen();
            else void document.documentElement.requestFullscreen?.().catch(() => undefined);
          }}
        >
          <Icon icon={fullScreen ? 'full-screen-exit' : 'full-screen'} size={16} />
        </button>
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
