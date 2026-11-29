import { type Envelope, type Workbook } from '@usual-office/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { AccountButton } from '../account/AccountButton.tsx';
import { hrefOf } from '../route.ts';
import { saveChanges, type SheetFile, updateFile } from '../storage.ts';
import { BottomBar } from './bottom/BottomBar.tsx';
import { CommentCard } from './comments/CommentCard.tsx';
import { type Change, type Editor, EditorContext, useEditorState } from './editor.tsx';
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

/** The changes made and not saved yet, and a copy of the workbook asked for. */
type Unsaved = {
  /** Each with what to do once it is saved. */
  changes: { envelope: Envelope; saved?: () => void }[];
  /** How many changes have been made since opening. */
  made: number;
  /** The newest copy asked for: the workbook after the first `made` changes. */
  copy: { content: string; made: number } | undefined;
  /** Changes made, and their size, since the copy was last asked for. */
  since: { changes: number; bytes: number };
};

/**
 * How many changes, or how much of them (as stored, two bytes a character), after its saved
 * copy before a file's copy is renewed: opening it applies them all to the copy.
 */
export const RENEW_CHANGES = 500;
export const RENEW_BYTES = 2 * 1024 * 1024;

/**
 * A spreadsheet: loaded from storage, changed by operations, and each change saved once
 * applied. `replayed` is how many changes after its saved copy it opened with.
 */
export function SheetEditor({
  file,
  workbook,
  replayed,
}: {
  file: SheetFile;
  workbook: Workbook;
  replayed: number;
}) {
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
  const versions = useVersionRecorder(file.id, file.updatedAt, report);
  // The changes not saved yet (a failed save's are tried again with the next), the newest copy
  // of the workbook to save in place of the changes it holds, and how many there are since.
  const unsaved = useRef<Unsaved>({
    changes: [],
    made: 0,
    copy: undefined,
    since: { changes: replayed, bytes: 0 },
  });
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

  /** Saves, one save after another, so that changes are kept in the order they were made. */
  function save(field: SaveField, write: () => Promise<void>, onSaved?: () => void) {
    const setField = (status: Status) => setFields((old) => ({ ...old, [field]: status }));
    setField('saving');
    const finish = (result: Status) => {
      if (result === 'saved') {
        setUpdatedAt(Date.now());
        onSaved?.();
      }
      // A newer save can supersede this one, but only for the same field.
      if (latest.current[field] === saving) setField(result);
    };
    const saving = saves.current.then(write).then(
      () => finish('saved'),
      () => finish('failed'),
    );
    saves.current = saving;
    latest.current[field] = saving;
  }

  /** Asks for a copy of the workbook, holding the changes made up to `made`, to be saved. */
  function copy(content: string, made: number) {
    const state = unsaved.current;
    state.copy = { content, made };
    state.since = { changes: state.made - made, bytes: 0 };
  }

  /** Saves what is not saved yet, after what is being saved. */
  function store() {
    save(
      'content',
      async () => {
        const state = unsaved.current;
        const changes = state.changes.slice();
        const pending = state.copy;
        if (changes.length === 0 && pending === undefined) return;
        const first = state.made - changes.length;
        // The copy holds the changes saved before and the first of these.
        const holds =
          pending === undefined
            ? undefined
            : {
                content: pending.content,
                holds: Math.min(Math.max(pending.made - first, 0), changes.length),
              };
        await saveChanges(
          file.id,
          changes.map(({ envelope }) => envelope),
          holds,
        );
        state.changes.splice(0, changes.length);
        if (state.copy === pending) state.copy = undefined;
        for (const change of changes) change.saved?.();
      },
      () => versions.saved(),
    );
  }

  /**
   * Saves a change, with the version before it when one is due (a saved copy too), and, every
   * so many changes, a new saved copy of the workbook.
   */
  function saveChange({ envelope, applied, before }: Change) {
    const state = unsaved.current;
    const keepVersion =
      before !== undefined && applied.reverse.length > 0 ? versions.keep(before) : undefined;
    if (keepVersion !== undefined && before !== undefined) copy(before, state.made);
    state.made += 1;
    state.changes.push({ envelope, ...(keepVersion === undefined ? {} : { saved: keepVersion }) });
    state.since.changes += 1;
    state.since.bytes += JSON.stringify(envelope).length * 2;
    if (state.since.changes >= RENEW_CHANGES || state.since.bytes >= RENEW_BYTES) {
      copy(live.current.workbook.toJson(), state.made);
    }
    store();
  }

  /** Renews the saved copy when it misses any change: on opening, and on leaving. */
  function renewIfBehind() {
    const state = unsaved.current;
    if (state.since.changes === 0) return;
    copy(live.current.workbook.toJson(), state.made);
    store();
  }

  const editor = useEditorState(workbook, { onChange: saveChange, wantsBefore: versions.due });
  const live = useRef(editor);
  useLayoutEffect(() => {
    live.current = editor;
    latestEditor.current = editor;
  });
  // On opening and on leaving, before the workbook is freed (its page's effect frees it, after
  // this one's).
  const renewing = useRef(renewIfBehind);
  useLayoutEffect(() => {
    renewing.current = renewIfBehind;
  });
  useLayoutEffect(() => {
    const renewNow = () => renewing.current();
    renewNow();
    return renewNow;
  }, []);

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
    saveName(name);
  }

  function saveName(name: string) {
    save('name', () => updateFile(file.id, { name }).then(() => undefined));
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
                  saveName(name);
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
