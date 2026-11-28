import { type CellView, type Op, type SheetInfo, toA1, Workbook } from '@usual-office/core';
import { useEffect, useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { getFile, markOpened, updateFile } from '../storage.ts';
import { Grid } from './Grid.tsx';
import { SheetTabs } from './SheetTabs.tsx';

type Loaded = { name: string; workbook: Workbook };
type Status = 'saved' | 'saving' | 'failed';
type Refusal = { operation: Op['type']; message: string };

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<Loaded | string>();
  const [cells, setCells] = useState<CellView[]>([]);
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [sheet, setSheet] = useState('');
  const [opening, setOpening] = useState(0);
  const cellInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>('saved');
  const [error, setError] = useState<Refusal>();
  const saves = useRef(Promise.resolve());
  const pendingTitle = useRef<{ name: string } | undefined>(undefined);

  useEffect(() => {
    let workbook: Workbook | undefined;
    let cancelled = false;
    async function load() {
      const file = await getFile(id);
      if (cancelled) return;
      if (file === undefined) throw new Error('There is no such file.');
      workbook = Workbook.fromJson(file.content);
      const listed = workbook.sheets();
      const first = listed[0]?.id ?? '';
      const contents = workbook.cells(first);
      await markOpened(id);
      if (cancelled) return;
      setSheets(listed);
      setSheet(first);
      setCells(contents);
      setLoaded({ name: file.name, workbook });
    }
    void load().catch((cause: unknown) => {
      if (!cancelled) setLoaded(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      cancelled = true;
      workbook?.free();
    };
  }, [id]);

  if (loaded === undefined) return null;
  if (typeof loaded === 'string') {
    return (
      <div className="missing">
        <p role="alert">{loaded}</p>
        <a href={hrefOf({ page: 'workspace' })}>Back to the workspace</a>
      </div>
    );
  }
  const { name: fileName, workbook } = loaded;

  /** Saves, one save after another, so that the last change is the one kept. */
  function save(name?: string) {
    if (name !== undefined) {
      setLoaded({ name, workbook });
      pendingTitle.current = { name };
    }
    const title = pendingTitle.current;
    const snapshot = { content: workbook.toJson(), updatedAt: Date.now() };
    setStatus('saving');
    const finish = (result: Status) => {
      if (saves.current === saving) setStatus(result);
    };
    const saving = saves.current
      .then(async () => {
        // A failed title save stays pending until it, or a newer rename, reaches storage.
        const rename = pendingTitle.current === title ? title : undefined;
        await updateFile(id, { ...snapshot, ...rename });
        if (pendingTitle.current === rename) pendingTitle.current = undefined;
      })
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
    save();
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
          defaultValue={fileName}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim();
            if (name !== '' && name !== fileName) save(name);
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
