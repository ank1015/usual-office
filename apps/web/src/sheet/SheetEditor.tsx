import { type Workbook } from '@usual-office/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { AccountButton } from '../account/AccountButton.tsx';
import { hrefOf } from '../route.ts';
import { type SheetFile, updateFile } from '../storage.ts';
import { BottomBar } from './bottom/BottomBar.tsx';
import { CommentCard } from './comments/CommentCard.tsx';
import { type Editor, EditorContext, useEditorState } from './editor.tsx';
import { FileInfoContext } from './fileInfo.ts';
import { Grid } from './Grid.tsx';
import { LinkLayer } from './links/LinkLayer.tsx';
import { GridMenu } from './menu/GridMenu.tsx';
import { SheetPanels } from './SheetPanels.tsx';
import { TablePopups } from './table/TablePopups.tsx';
import { reportTo } from './ribbon/FileMenu.tsx';
import { DialogHost, usePaneId } from './ribbon/hosts.tsx';
import { Icon } from './ribbon/Icon.tsx';
import { SearchBox } from './ribbon/SearchBox.tsx';
import { Tooltips } from './ribbon/Tooltips.tsx';
import { WorkbookRibbon } from './ribbon/WorkbookRibbon.tsx';
import { showToast, Toasts } from './toast.tsx';
import {
  VERSION_PANE,
  dayLabel,
  timeLabel,
  WorkbookOrVersion,
} from './versions/VersionHistory.tsx';
import { stopViewing, useVersionRecorder, useVersions } from './versions/versions.ts';
import { resetViewOptions, useViewOptions } from './viewOptions.ts';
import './sheet.css';
import './ribbon/ribbon.css';
import './excel.css';

type Status = 'saved' | 'saving' | 'failed';
type SaveField = 'name' | 'content';

/** What the visible "Not saved" note's tooltip says, as Excel explains a problem. */
const NOT_SAVED_TIP =
  "Your latest changes couldn't be saved on this device. Keep this tab open: the next change, or entering the name again, tries again.";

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
  const title = useRef<HTMLInputElement>(null);
  const latestEditor = useRef<Pick<Editor, 'setError'>>(null);
  const report = (cause: unknown) => {
    if (latestEditor.current !== null) reportTo(latestEditor.current, cause);
  };
  const versions = useVersionRecorder(file.id, file.content, file.updatedAt, report);
  const { viewing } = useVersions();
  const paneId = usePaneId();
  const { gridlines } = useViewOptions();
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
      if (result === 'saved' && 'content' in changes) versions.saved(changes.content);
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
  const live = useRef(editor);
  useLayoutEffect(() => {
    live.current = editor;
    latestEditor.current = editor;
  });

  // A workbook opens with its gridlines shown: before its grid is first drawn.
  useState(resetViewOptions);
  // Closing Version History leaves the version it showed.
  useEffect(() => {
    if (viewing !== undefined && paneId !== VERSION_PANE) stopViewing();
  }, [viewing, paneId]);

  function rename(name: string) {
    if (title.current !== null) title.current.value = name;
    requestedName.current = name;
    setShownName(name);
    save({ name });
  }

  const state = statuses.includes('failed')
    ? 'failed'
    : statuses.includes('saving')
      ? 'saving'
      : 'saved';

  return (
    <EditorContext value={editor}>
      <FileInfoContext
        value={{
          id: file.id,
          name: shownName,
          createdAt: file.createdAt,
          updatedAt,
          status: message,
          rename,
          current: () => live.current.workbook.toJson(),
        }}
      >
        <div className="editor" data-gridlines={gridlines ? undefined : 'hidden'}>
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
              ref={title}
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
            {/* Excel shows nothing while all is saved, and a red note when it is not; screen
                readers and tests read the status either way. */}
            <span
              role="status"
              className="sheet-status x-saved"
              data-state={state}
              data-tip={state === 'failed' ? NOT_SAVED_TIP : undefined}
            >
              {state === 'failed' ? <Icon icon="file:not-saved" size={16} /> : null}
              {message}
            </span>
            <SearchBox />
            <AccountButton afterClose={editor.focusGrid} />
          </header>
          <div className="x-ribbon-slot" inert={viewing !== undefined}>
            <WorkbookRibbon />
          </div>
          <WorkbookOrVersion
            restore={(version) => {
              // The workbook replaced is kept as a version of its own, as Excel does.
              versions.keepNext();
              editor.restore(version.content);
              stopViewing();
              showToast(
                `Restored the version of ${dayLabel(version.at)}, ${timeLabel(version.at)}`,
              );
            }}
          >
            <Grid key={`${editor.sheet}:${editor.opening}`} />
            <BottomBar />
          </WorkbookOrVersion>
          <GridMenu />
          <SheetPanels />
          <CommentCard />
          <LinkLayer />
          <TablePopups />
          <DialogHost />
          <Toasts />
          <Tooltips />
        </div>
      </FileInfoContext>
    </EditorContext>
  );
}
