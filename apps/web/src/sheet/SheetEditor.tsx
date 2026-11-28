import { type Workbook } from '@usual-office/core';
import { useRef, useState } from 'react';

import { hrefOf } from '../route.ts';
import { type SheetFile, updateFile } from '../storage.ts';
import { BottomBar } from './bottom/BottomBar.tsx';
import { CommentCard } from './comments/CommentCard.tsx';
import { EditorContext, useEditorState } from './editor.tsx';
import { Grid } from './Grid.tsx';
import { LinkLayer } from './links/LinkLayer.tsx';
import { GridMenu } from './menu/GridMenu.tsx';
import { SheetPanels } from './SheetPanels.tsx';
import { TablePopups } from './table/TablePopups.tsx';
import { Toolbar, ToolbarToggle } from './toolbar/Toolbar.tsx';
import './sheet.css';

type Status = 'saved' | 'saving' | 'failed';
type SaveField = 'name' | 'content';

/** A spreadsheet: loaded from storage, changed by operations, and saved after each one. */
export function SheetEditor({ file, workbook }: { file: SheetFile; workbook: Workbook }) {
  const requestedName = useRef(file.name);
  const [toolbarShown, setToolbarShown] = useState(true);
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

  function toggleToolbar() {
    setToolbarShown((shown) => !shown);
    editor.focusGrid();
  }

  return (
    <EditorContext value={editor}>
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
        <Grid key={`${editor.sheet}:${editor.opening}`} />
        <BottomBar />
        <GridMenu />
        <SheetPanels />
        <CommentCard />
        <LinkLayer />
        <TablePopups />
      </div>
    </EditorContext>
  );
}
