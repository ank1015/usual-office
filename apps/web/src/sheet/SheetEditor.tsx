import { type CellView, type Op, type SheetInfo, toA1, Workbook } from '@usual-office/core';
import { useEffect, useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { type FileRecord, getFile, putFile } from '../storage.ts';
import { Grid } from './Grid.tsx';
import { SheetTabs } from './SheetTabs.tsx';

type Loaded = { file: FileRecord; workbook: Workbook };
type Status = 'saved' | 'saving' | 'failed';
type Refusal = { operation: Op['type']; message: string };

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<Loaded | 'missing' | undefined>();
  const [cells, setCells] = useState<CellView[]>([]);
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [sheet, setSheet] = useState('');
  const [opening, setOpening] = useState(0);
  const cellInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>('saved');
  const [error, setError] = useState<Refusal>();
  const saves = useRef(Promise.resolve());

  useEffect(() => {
    let workbook: Workbook | undefined;
    let cancelled = false;
    void getFile(id).then((file) => {
      if (cancelled) return;
      if (file === undefined) return setLoaded('missing');
      workbook = Workbook.fromJson(file.content);
      const listed = workbook.sheets();
      const first = listed[0]?.id ?? '';
      setSheets(listed);
      setSheet(first);
      setCells(workbook.cells(first));
      setLoaded({ file, workbook });
    });
    return () => {
      cancelled = true;
      workbook?.free();
    };
  }, [id]);

  if (loaded === undefined) return null;
  if (loaded === 'missing') {
    return (
      <div className="missing">
        <p>There is no such file.</p>
        <a href={hrefOf({ page: 'workspace' })}>Back to the workspace</a>
      </div>
    );
  }
  const { file, workbook } = loaded;

  /** Saves, one save after another, so that the last change is the one kept. */
  function save(changes: Partial<FileRecord>) {
    Object.assign(file, changes, { content: workbook.toJson(), updatedAt: Date.now() });
    const snapshot = { ...file };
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
            if (name !== '' && name !== file.name) save({ name });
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
