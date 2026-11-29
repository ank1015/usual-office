import { clockNow, CoreError, type Envelope, Workbook } from '@usual-office/core';
import { useEffect, useState } from 'react';

import { hrefOf } from '../route.ts';
import { SheetEditor } from '../sheet/SheetEditor.tsx';
import { openFile, type SheetFile, type UploadFile } from '../storage.ts';
import { downloadFile } from './transfer.ts';

export function FilePage({ id }: { id: string }) {
  const [opened, setOpened] = useState<
    | { file: SheetFile; workbook: Workbook; replayed: number }
    | { file: UploadFile }
    | { error: string }
  >();
  const [downloadError, setDownloadError] = useState<string>();
  useEffect(() => {
    let live = true;
    let workbook: Workbook | undefined;
    void openFile(id)
      .then((found) => {
        if (!live) return;
        if (found === undefined) throw new Error('There is no such file.');
        const { file, changes } = found;
        if (file.kind === 'upload') return setOpened({ file });
        workbook = opening(file.content, changes);
        setOpened({ file, workbook, replayed: changes.length });
      })
      .catch((cause: unknown) => {
        if (live) setOpened({ error: cause instanceof Error ? cause.message : String(cause) });
      });
    return () => {
      live = false;
      workbook?.free();
    };
  }, [id]);

  if (opened === undefined) return null;
  if ('error' in opened) {
    return (
      <main className="missing">
        <p role="alert">{opened.error}</p>
        <a href={hrefOf({ page: 'workspace' })}>Back to the workspace</a>
      </main>
    );
  }
  if ('workbook' in opened) {
    return <SheetEditor file={opened.file} workbook={opened.workbook} replayed={opened.replayed} />;
  }
  const { file } = opened;
  return (
    <main className="missing">
      <a href={hrefOf({ page: 'workspace' })}>Back to files</a>
      <h1>{file.name} can't be opened yet</h1>
      <button
        type="button"
        onClick={() => {
          setDownloadError(undefined);
          void downloadFile(file.id).catch((cause: unknown) =>
            setDownloadError(cause instanceof Error ? cause.message : String(cause)),
          );
        }}
      >
        Download
      </button>
      {downloadError !== undefined && <p role="alert">{downloadError}</p>}
    </main>
  );
}

/**
 * A spreadsheet as it is now: its saved copy, with the changes after it applied in order, each
 * at the time it was made.
 */
export function opening(content: string, changes: Envelope[]): Workbook {
  const workbook = Workbook.fromJson(content);
  for (const change of changes) {
    try {
      workbook.applyEnvelope(change);
    } catch (refused) {
      // Only changes the engine applied are kept, so one is refused only when another tab's
      // changes to the same file came in between. Refused, it changes nothing (the engine
      // refuses a change whole), and the file opens with the others, as the server will.
      if (!(refused instanceof CoreError)) throw refused;
    }
  }
  // Each change was applied at its own time: what the workbook shows is of now.
  if (changes.length > 0) workbook.setClock(clockNow());
  return workbook;
}
