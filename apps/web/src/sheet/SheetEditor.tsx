import { type Op, type Workbook } from '@usual-office/core';
import { useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { type SheetFile, updateFile } from '../storage.ts';
import { Grid } from './Grid.tsx';
import { SheetTabs } from './SheetTabs.tsx';
import { Toolbar, ToolbarToggle } from './Toolbar.tsx';
import './sheet.css';

type Status = 'saved' | 'saving' | 'failed';
type SaveField = 'name' | 'content';
type Refusal = { operation: Op['type']; message: string };

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ file, workbook }: { file: SheetFile; workbook: Workbook }) {
  const [sheets, setSheets] = useState(() => workbook.sheets());
  const [sheet, setSheet] = useState(sheets[0]?.id ?? '');
  const [layout, setLayout] = useState(() => workbook.layout(sheet));
  const [cells, setCells] = useState(() => workbook.cells(sheet));
  const requestedName = useRef(file.name);
  const [opening, setOpening] = useState(0);
  const [toolbarShown, setToolbarShown] = useState(true);
  const cellInput = useRef<HTMLInputElement>(null);
  const [fields, setFields] = useState<Record<SaveField, Status>>({
    name: 'saved',
    content: 'saved',
  });
  const [error, setError] = useState<Refusal>();
  const saves = useRef(Promise.resolve());
  const latest = useRef<Partial<Record<SaveField, Promise<void>>>>({});
  const statuses = Object.values(fields);
  const message = statuses.includes('failed')
    ? 'Not saved'
    : statuses.includes('saving')
      ? 'Saving…'
      : 'All changes saved';

  /** Saves, one save after another, so that the last change is the one kept. */
  function save(changes: { name: string } | { content: string }) {
    const field = 'name' in changes ? 'name' : 'content';
    const setField = (status: Status) => setFields((old) => ({ ...old, [field]: status }));
    setField('saving');
    const finish = (result: Status) => {
      // A newer snapshot can supersede this one, but only for the same field.
      if (latest.current[field] === saving) setField(result);
    };
    const saving = saves.current
      .then(() => updateFile(file.id, changes))
      .then(
        () => finish('saved'),
        () => finish('failed'),
      );
    saves.current = saving;
    latest.current[field] = saving;
  }

  function openSheet(sheetId: string) {
    setSheet(sheetId);
    setLayout(workbook.layout(sheetId));
    setCells(workbook.cells(sheetId));
    // A fresh grid selects A1 and takes focus, even when reopening the current tab.
    setOpening((n) => n + 1);
  }

  function focusGrid() {
    cellInput.current?.focus({ preventScroll: true });
  }

  function toggleToolbar() {
    setToolbarShown((shown) => !shown);
    focusGrid();
  }

  function addSheet() {
    const names = new Set(workbook.sheets().map(({ name }) => name.toLowerCase()));
    let n = 1;
    while (names.has(`sheet${n}`)) n++;
    apply({ type: 'addSheet', id: crypto.randomUUID(), name: `Sheet${n}` });
  }

  function apply(op: Op) {
    try {
      workbook.apply(op);
    } catch (e) {
      setError({ operation: op.type, message: e instanceof Error ? e.message : String(e) });
      return;
    }
    // Clicking Add sheet can submit a rename first. A successful add must not hide its refusal.
    setError((previous) =>
      op.type === 'addSheet' && previous?.operation === 'renameSheet' ? previous : undefined,
    );
    if (op.type === 'addSheet' || op.type === 'renameSheet') setSheets(workbook.sheets());
    if (op.type === 'setSheetSize') setLayout(workbook.layout(sheet));
    if (op.type === 'addSheet') {
      openSheet(op.id);
    } else {
      // Re-read computed values as well as inputs: an edit or rename can affect formulas.
      setCells(workbook.cells(sheet));
    }
    save({ content: workbook.toJson() });
  }

  return (
    <div className="editor">
      <header className="sheet-header">
        <a href={hrefOf({ page: 'workspace' })} aria-label="Back to the workspace">
          <img src="/icon.svg" width="26" height="26" alt="" />
        </a>
        <input
          className="sheet-title"
          aria-label="File name"
          defaultValue={file.name}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim();
            if (name !== '' && (name !== requestedName.current || fields.name === 'failed')) {
              requestedName.current = name;
              save({ name });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <span role="status" className="sheet-status">
          {message}
        </span>
        {toolbarShown ? null : <ToolbarToggle show onClick={toggleToolbar} />}
      </header>
      {toolbarShown ? <Toolbar onHide={toggleToolbar} /> : null}
      <Grid
        key={opening}
        input={cellInput}
        cells={cells}
        layout={layout}
        onSet={(row, col, input) => apply({ type: 'setCell', sheet, row, col, input })}
        onClear={(ranges) => apply({ type: 'clearCells', sheet, ranges })}
        onAppendRows={(rows) =>
          apply({ type: 'setSheetSize', sheet, rows, columns: layout.columnCount })
        }
      />
      <footer className="sheet-footer">
        <SheetTabs
          sheets={sheets}
          active={sheet}
          onOpen={openSheet}
          onAdd={addSheet}
          onRename={(sheetId, name) => apply({ type: 'renameSheet', sheet: sheetId, name })}
          focusGrid={focusGrid}
        />
        {error === undefined ? null : (
          <p role="alert" className="error sheet-error">
            {error.message}
          </p>
        )}
      </footer>
    </div>
  );
}
