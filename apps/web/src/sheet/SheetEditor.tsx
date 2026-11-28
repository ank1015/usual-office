import { type Op, toA1, type Workbook } from '@usual-office/core';
import { useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { putFile, type SheetFile } from '../storage.ts';
import { Grid } from './Grid.tsx';
import { SheetTabs } from './SheetTabs.tsx';

type Status = 'saved' | 'saving' | 'failed';
type Refusal = { operation: Op['type']; message: string };

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ file, workbook }: { file: SheetFile; workbook: Workbook }) {
  const [sheets, setSheets] = useState(() => workbook.sheets());
  const [sheet, setSheet] = useState(sheets[0]?.id ?? '');
  const [cells, setCells] = useState(() => workbook.cells(sheet));
  const latest = useRef(file);
  const [opening, setOpening] = useState(0);
  const cellInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>('saved');
  const [error, setError] = useState<Refusal>();
  const saves = useRef(Promise.resolve());

  /** Saves, one save after another, so that the last change is the one kept. */
  function save(changes: Partial<Pick<SheetFile, 'name'>>) {
    const snapshot = {
      ...latest.current,
      ...changes,
      content: workbook.toJson(),
      updatedAt: Date.now(),
    };
    latest.current = snapshot;
    setStatus('saving');
    const finish = (result: Status) => {
      if (saves.current === saving) setStatus(result);
    };
    const saving = saves.current
      .then(() => putFile(snapshot))
      .then(
        () => finish('saved'),
        () => finish('failed'),
      );
    saves.current = saving;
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
    if (op.type === 'setCell') {
      setCells(workbook.cells(sheet));
    } else {
      setSheets(workbook.sheets());
      if (op.type === 'addSheet') openSheet(op.id);
    }
    save({});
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
            if (name !== '' && name !== latest.current.name) save({ name });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <span role="status" className="status">
          {status === 'saved' ? 'All changes saved' : status === 'saving' ? 'Saving…' : 'Not saved'}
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
