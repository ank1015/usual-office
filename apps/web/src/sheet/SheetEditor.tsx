import { type Op, toA1, type Workbook } from '@usual-office/core';
import { useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { type SheetFile, updateFile } from '../storage.ts';
import { Grid } from './Grid.tsx';
import { SheetTabs } from './SheetTabs.tsx';

type Status = 'saved' | 'saving' | 'failed';
type SaveField = 'name' | 'content';
type Refusal = { operation: Op['type']; message: string };

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ file, workbook }: { file: SheetFile; workbook: Workbook }) {
  const [sheets, setSheets] = useState(() => workbook.sheets());
  const [sheet, setSheet] = useState(sheets[0]?.id ?? '');
  const [cells, setCells] = useState(() => workbook.cells(sheet));
  const requestedName = useRef(file.name);
  const [opening, setOpening] = useState(0);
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
    setCells(workbook.cells(sheetId));
    // A fresh grid selects A1 and takes focus, even when reopening the current tab.
    setOpening((n) => n + 1);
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
    if (op.type !== 'setCell') setSheets(workbook.sheets());
    if (op.type === 'addSheet') {
      openSheet(op.id);
    } else if (op.type === 'setCell' || op.type === 'renameSheet') {
      // A rename can rewrite inputs and resolve references on the open sheet.
      setCells(workbook.cells(sheet));
    }
    save({ content: workbook.toJson() });
  }

  return (
    <div className="editor">
      <header className="bar">
        <a href={hrefOf({ page: 'workspace' })} aria-label="Back to the workspace">
          ←
        </a>
        <input
          className="title"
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
        <span role="status" className="status">
          {message}
        </span>
      </header>
      {error === undefined ? null : (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      <Grid
        key={opening}
        input={cellInput}
        cells={cells}
        onSet={(row, col, input) => apply({ type: 'setCell', sheet, row, col, input })}
        addressOf={toA1}
      />
      <SheetTabs
        sheets={sheets}
        active={sheet}
        onOpen={openSheet}
        onAdd={addSheet}
        onRename={(sheetId, name) => apply({ type: 'renameSheet', sheet: sheetId, name })}
        focusGrid={() => cellInput.current?.focus()}
      />
    </div>
  );
}
