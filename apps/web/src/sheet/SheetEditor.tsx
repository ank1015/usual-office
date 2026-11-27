import { type CellView, type Op, toA1, Workbook } from '@usual-office/core';
import { useEffect, useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { type FileRecord, getFile, putFile } from '../storage.ts';
import { Grid } from './Grid.tsx';

type Loaded = { file: FileRecord; workbook: Workbook };
type Status = 'saved' | 'saving' | 'failed';

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<Loaded | 'missing' | undefined>();
  const [cells, setCells] = useState<CellView[]>([]);
  const [sheet, setSheet] = useState<string>('');
  const [status, setStatus] = useState<Status>('saved');
  const [error, setError] = useState<string | undefined>();
  const saves = useRef(Promise.resolve());

  useEffect(() => {
    let workbook: Workbook | undefined;
    let cancelled = false;
    void getFile(id).then((file) => {
      if (cancelled) return;
      if (file === undefined) return setLoaded('missing');
      workbook = Workbook.fromJson(file.content);
      const first = workbook.sheets()[0]?.id ?? '';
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
    saves.current = saves.current
      .then(() => putFile(snapshot))
      .then(
        () => setStatus('saved'),
        () => setStatus('failed'),
      );
  }

  function apply(op: Op) {
    try {
      workbook.apply(op);
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    setCells(workbook.cells(sheet));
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
          {error}
        </p>
      )}
      <Grid
        cells={cells}
        onSet={(row, col, input) => apply({ type: 'setCell', sheet, row, col, input })}
        addressOf={toA1}
      />
    </div>
  );
}
