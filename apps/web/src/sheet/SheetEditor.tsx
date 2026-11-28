import { type Workbook } from '@usual-office/core';
import { useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { type SheetFile, updateFile } from '../storage.ts';
import { BottomBar } from './bottom/BottomBar.tsx';
import { CommentCard } from './comments/CommentCard.tsx';
import { EditorContext, useEditorState } from './editor.tsx';
import { FileInfoContext } from './fileInfo.ts';
import { Grid } from './Grid.tsx';
import { LinkLayer } from './links/LinkLayer.tsx';
import { GridMenu } from './menu/GridMenu.tsx';
import { SheetPanels } from './SheetPanels.tsx';
import { TablePopups } from './table/TablePopups.tsx';
import { DialogHost } from './ribbon/hosts.tsx';
import { Icon } from './ribbon/Icon.tsx';
import { SearchBox } from './ribbon/SearchBox.tsx';
import { Tooltips } from './ribbon/Tooltips.tsx';
import { WorkbookRibbon } from './ribbon/WorkbookRibbon.tsx';
import './sheet.css';
import './ribbon/ribbon.css';
import './excel.css';

type Status = 'saved' | 'saving' | 'failed';
type SaveField = 'name' | 'content';

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ file, workbook }: { file: SheetFile; workbook: Workbook }) {
  const requestedName = useRef(file.name);
  // What the File menu shows of the file: its name and when it last changed.
  const [shownName, setShownName] = useState(file.name);
  const [updatedAt, setUpdatedAt] = useState(file.updatedAt);
  const [fields, setFields] = useState<Record<SaveField, Status>>({
    name: 'saved',
    content: 'saved',
  });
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
      if (result === 'saved') setUpdatedAt(Date.now());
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

  const editor = useEditorState(workbook, (content) => save({ content }));

  return (
    <EditorContext value={editor}>
      <FileInfoContext
        value={{
          id: file.id,
          name: shownName,
          createdAt: file.createdAt,
          updatedAt,
          status: message,
        }}
      >
        <div className="editor">
          <header className="sheet-header x-top-bar">
            <a
              className="x-waffle"
              href={hrefOf({ page: 'workspace' })}
              aria-label="Back to the workspace"
              data-tip="Back to the workspace"
            >
              <Icon icon="waffle" />
            </a>
            <img className="x-logo" src="/icon.svg" width="24" height="24" alt="Usual Office" />
            <input
              className="sheet-title"
              aria-label="File name"
              defaultValue={file.name}
              onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                if (name !== '' && (name !== requestedName.current || fields.name === 'failed')) {
                  requestedName.current = name;
                  setShownName(name);
                  save({ name });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
            <span
              role="status"
              className="sheet-status x-saved"
              data-state={
                statuses.includes('failed')
                  ? 'failed'
                  : statuses.includes('saving')
                    ? 'saving'
                    : 'saved'
              }
              data-tip={message}
            >
              <Icon
                icon={
                  statuses.includes('failed')
                    ? 'cloud-failed'
                    : statuses.includes('saving')
                      ? 'cloud-saving'
                      : 'cloud-saved'
                }
              />
              <span className="hidden">{message}</span>
            </span>
            <SearchBox />
          </header>
          <WorkbookRibbon />
          <Grid key={`${editor.sheet}:${editor.opening}`} />
          <BottomBar />
          <GridMenu />
          <SheetPanels />
          <CommentCard />
          <LinkLayer />
          <TablePopups />
          <DialogHost />
          <Tooltips />
        </div>
      </FileInfoContext>
    </EditorContext>
  );
}
