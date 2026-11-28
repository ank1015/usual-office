import { Workbook } from '@usual-office/core';
import { useEffect, useState } from 'react';

import { hrefOf } from '../route.ts';
import { SheetEditor } from '../sheet/SheetEditor.tsx';
import { openFile, type SheetFile, type UploadFile } from '../storage.ts';
import { downloadFile } from './transfer.ts';

export function FilePage({ id }: { id: string }) {
  const [opened, setOpened] = useState<
    { file: SheetFile; workbook: Workbook } | { file: UploadFile } | 'missing' | 'failed'
  >();
  useEffect(() => {
    let live = true;
    let workbook: Workbook | undefined;
    void openFile(id)
      .then((file) => {
        if (!live) return;
        if (file === undefined) return setOpened('missing');
        if (file.kind === 'upload') return setOpened({ file });
        workbook = Workbook.fromJson(file.content);
        setOpened({ file, workbook });
      })
      .catch(() => {
        if (live) setOpened('failed');
      });
    return () => {
      live = false;
      workbook?.free();
    };
  }, [id]);

  if (opened === undefined) return null;
  if (opened === 'missing' || opened === 'failed') {
    return (
      <main className="missing">
        <p role={opened === 'failed' ? 'alert' : undefined}>
          {opened === 'failed'
            ? 'Could not read this file from storage.'
            : 'There is no such file.'}
        </p>
        <a href={hrefOf({ page: 'workspace' })}>Back to the workspace</a>
      </main>
    );
  }
  if ('workbook' in opened) return <SheetEditor file={opened.file} workbook={opened.workbook} />;
  const { file } = opened;
  return (
    <main className="unavailable-file">
      <a href={hrefOf({ page: 'workspace' })}>Back to files</a>
      <h1>{file.name} can't be opened yet</h1>
      <button type="button" onClick={() => downloadFile(file)}>
        Download
      </button>
    </main>
  );
}
