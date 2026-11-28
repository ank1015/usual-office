import { Workbook } from '@usual-office/core';
import { useEffect, useState } from 'react';

import { hrefOf } from '../route.ts';
import { SheetEditor } from '../sheet/SheetEditor.tsx';
import { openFile, type SheetFile, type UploadFile } from '../storage.ts';
import { downloadFile } from './transfer.ts';

export function FilePage({ id }: { id: string }) {
  const [opened, setOpened] = useState<
    { file: SheetFile; workbook: Workbook } | { file: UploadFile } | { error: string }
  >();
  const [downloadError, setDownloadError] = useState<string>();
  useEffect(() => {
    let live = true;
    let workbook: Workbook | undefined;
    void openFile(id)
      .then((file) => {
        if (!live) return;
        if (file === undefined) throw new Error('There is no such file.');
        if (file.kind === 'upload') return setOpened({ file });
        workbook = Workbook.fromJson(file.content);
        setOpened({ file, workbook });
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
  if ('workbook' in opened) return <SheetEditor file={opened.file} workbook={opened.workbook} />;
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
