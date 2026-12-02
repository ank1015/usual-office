import { Workbook } from '@usual-office/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { AccountButton } from '../account/AccountButton.tsx';
import { useAccount } from '../account/account.ts';
import { downloadFile, importFile } from '../file/transfer.ts';
import { navigate } from '../route.ts';
import { askedToBackUp, BackupDialog } from '../share/BackupDialog.tsx';
import { ServerFileList } from '../share/ServerFileList.tsx';
import {
  addFiles,
  copyFile,
  createSpreadsheet,
  deleteFile,
  type FileRecord,
  isUpgradeBlocked,
  keepStorage,
  lastOpened,
  listFiles,
  type SheetFile,
  updateFile,
} from '../storage.ts';
import { deleteServerFile, listServerFiles, type ServerFile } from '../sync/serverFiles.ts';
import { Artwork } from './Artwork.tsx';
import { FileList, type Sort, type View } from './FileList.tsx';
import { kindOf } from './files.ts';
import { MenuButton } from './MenuButton.tsx';
import { useFileDrop } from './useFileDrop.ts';
import './workspace.css';

const VIEW_KEY = 'usual-office.workspace.view';
const NEW_KINDS = [
  { label: 'Spreadsheet', icon: 'sheet' },
  { label: 'Document', icon: 'doc' },
  { label: 'Presentation', icon: 'slides' },
] as const;

const KINDS = [
  ['all', 'All kinds'],
  ['spreadsheets', 'Spreadsheets'],
  ['documents', 'Documents'],
  ['presentations', 'Presentations'],
  ['other files', 'Other files'],
] as const;

/** What deleting a file does: an account's file goes from the server too (WORKSPACE-HOME-011). */
function deleteNote(file: FileRecord): string {
  const role = file.kind === 'sheet' ? file.server?.role : undefined;
  if (role === 'owner') {
    return 'This file cannot be brought back. It is deleted from your account, and for everyone it is shared with.';
  }
  if (role !== undefined) {
    return 'This deletes the copy on this device. The file is still shared with you, on your account.';
  }
  return 'This file cannot be brought back.';
}

/** Why the server did not delete a file of the account's, said in the dialog. */
function notDeleted(error: string): Error {
  if (error === 'offline') {
    return new Error(
      "You're offline. Connect to the internet to delete this file from your account.",
    );
  }
  if (error === 'signed_out') return new Error('Sign in to delete this file from your account.');
  return new Error(`This file could not be deleted from your account (${error}). Try again.`);
}

function DeleteDialog({
  file,
  onDelete,
  onClose,
}: {
  file: FileRecord;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    dialog.current?.showModal();
    cancel.current?.focus();
  }, []);

  async function confirm() {
    setDeleting(true);
    setError(undefined);
    try {
      await onDelete();
      dialog.current?.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="delete-dialog"
      aria-labelledby="delete-file-title"
      onClose={onClose}
      onCancel={(e) => {
        if (deleting) e.preventDefault();
      }}
    >
      <h2 id="delete-file-title">Delete {file.name}?</h2>
      <p>{deleteNote(file)}</p>
      {error !== undefined && <p role="alert">{error}</p>}
      <div className="dialog-buttons">
        <button
          ref={cancel}
          type="button"
          disabled={deleting}
          onClick={() => dialog.current?.close()}
        >
          Cancel
        </button>
        <button
          type="button"
          className="confirm-delete"
          disabled={deleting}
          onClick={() => void confirm()}
        >
          Delete
        </button>
      </div>
    </dialog>
  );
}

/** Every file of the workspace, and making new ones. */
export function Workspace({ blocked }: { blocked: boolean }) {
  const [files, setFiles] = useState<FileRecord[]>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]);
  const [sort, setSort] = useState<Sort>('last opened');
  const [view, setView] = useState<View>(() =>
    localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list',
  );
  const [toDelete, setToDelete] = useState<FileRecord>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();

  const account = useAccount();
  // Listed for an account: another's, or none signed in, shows none.
  const [listedOnServer, setServerFiles] = useState<{ account: string; files: ServerFile[] }>();
  // The account asked once on this device; dismissed, not again this page either.
  const [backupDone, setBackupDone] = useState<string>();

  const picker = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const add = useCallback((added: FileRecord[]) => {
    const ids = new Set(added.map(({ id }) => id));
    setFiles((current) => [...added, ...(current ?? []).filter(({ id }) => !ids.has(id))]);
  }, []);

  const report = useCallback((cause: unknown) => {
    setError(cause instanceof Error ? cause.message : String(cause));
  }, []);

  useEffect(() => {
    let live = true;
    void listFiles().then(
      (listed) => {
        if (live) add(listed);
      },
      (cause: unknown) => {
        if (live) report(cause);
      },
    );
    return () => {
      live = false;
    };
  }, [add, report]);

  // Signed in, the account's files on the server are listed too, as they are now.
  useEffect(() => {
    if (account === undefined) return;
    let live = true;
    void listServerFiles().then((answer) => {
      if (live && answer.ok) setServerFiles({ account: account.id, files: answer.value });
    });
    return () => {
      live = false;
    };
  }, [account]);

  const toBackUp =
    account === undefined || backupDone === account.id || askedToBackUp(account.id)
      ? []
      : (files ?? []).filter((file): file is SheetFile => file.kind === 'sheet' && !file.server);
  const here = new Set(files?.map((file) => (file.kind === 'sheet' ? file.server?.id : undefined)));
  const serverFiles =
    account !== undefined && listedOnServer?.account === account.id ? listedOnServer.files : [];
  const elsewhere = serverFiles.filter(({ id }) => !here.has(id));

  const upload = useCallback(
    (chosen: File[]) => {
      if (chosen.length === 0 || isUpgradeBlocked()) return;
      setError(undefined);
      setStatus('');
      async function storeUploads() {
        const now = Date.now();
        const imported = await Promise.all(chosen.map((file) => importFile(file, now)));
        const added = imported.map(({ record }) => record);
        // Don't queue a batch after the upgrade alert tells the user to close other tabs.
        if (isUpgradeBlocked()) return;
        await addFiles(added);
        add(added);
        // What a .docx left out, said after it (DOCS-FILE-011).
        const notes = imported.flatMap(({ note }, i) =>
          note === undefined ? [] : [chosen.length === 1 ? note : `${chosen[i]?.name}: ${note}`],
        );
        const said =
          chosen.length === 1 ? `Uploaded ${chosen[0]?.name}` : `${chosen.length} files uploaded`;
        setStatus([said, ...notes].join('. '));
        await keepStorage();
      }
      void storeUploads().catch(report);
    },
    [add, report],
  );
  const dragging = useFileDrop(upload);

  async function createSheet() {
    setCreating(true);
    setError(undefined);
    try {
      using workbook = Workbook.create();
      const file = await createSpreadsheet(workbook.toJson());
      void keepStorage().catch(report);
      navigate({ page: 'sheet', id: file.id });
    } catch (cause) {
      report(cause);
      setCreating(false);
    }
  }

  async function rename(file: FileRecord, name: string) {
    const renamed = await updateFile(file.id, { name });
    setFiles((now) => now?.map((entry) => (entry.id === file.id ? renamed : entry)));
  }

  async function copy(file: FileRecord) {
    const duplicate = await copyFile(file.id);
    add([duplicate]);
  }

  async function remove(file: FileRecord) {
    const server = file.kind === 'sheet' ? file.server : undefined;
    // The account's file goes from the server first: kept there, it would be listed again under
    // "On your account". Already gone there (404), only this device's copy is left to delete.
    if (server?.role === 'owner') {
      const answer = await deleteServerFile(server.id);
      if (!answer.ok && answer.status !== 404) throw notDeleted(answer.error);
      setServerFiles(
        (now) => now && { ...now, files: now.files.filter(({ id }) => id !== server.id) },
      );
    }
    await deleteFile(file.id);
    setFiles((now) => now?.filter(({ id }) => id !== file.id));
  }

  const locale = navigator.language;
  const lower = query.toLocaleLowerCase(locale);
  const collator = new Intl.Collator(navigator.languages, { sensitivity: 'accent' });
  const listed = files
    ?.filter(
      (file) =>
        (kind[0] === 'all' || kindOf(file) === kind[0]) &&
        file.name.toLocaleLowerCase(locale).includes(lower),
    )
    .toSorted((a, b) =>
      sort === 'name'
        ? collator.compare(a.name, b.name)
        : lastOpened(b) - lastOpened(a) || (b.openSequence ?? 0) - (a.openSequence ?? 0),
    );

  return (
    <div className="workspace">
      <header className="workspace-header">
        <h1>
          <img src="/icon.svg" width="24" height="24" alt="" />
          Usual Office
        </h1>
        <label className="file-search">
          <Artwork name="search" size={18} />
          <input
            type="search"
            aria-label="Search files"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </label>
        <AccountButton />
      </header>

      <section className="workspace-new" aria-label="New">
        <h2>New</h2>
        <div className="new-files">
          {NEW_KINDS.map(({ label, icon }) => (
            <button
              key={icon}
              type="button"
              className="new-file"
              aria-label={`New ${label.toLowerCase()}`}
              aria-disabled={icon === 'sheet' ? undefined : true}
              disabled={icon === 'sheet' && (blocked || creating)}
              onClick={icon === 'sheet' ? () => void createSheet() : undefined}
            >
              <span>
                <Artwork name={icon} size={36} />
              </span>
              {label}
            </button>
          ))}
        </div>
      </section>

      <main>
        <div className="files-head">
          <h2>Files</h2>
          {listed !== undefined && (files?.length !== 0 || query !== '' || kind[0] !== 'all') && (
            <>
              <MenuButton
                label={`Kind: ${kind[0]}`}
                menuLabel="Kind"
                className="toolbar-button"
                items={KINDS.map((choice) => ({ label: choice[1], action: () => setKind(choice) }))}
              >
                {kind[1]}
                <Artwork name="caret" size={16} />
              </MenuButton>
              <MenuButton
                label={`Sort: ${sort}`}
                menuLabel="Sort"
                className="toolbar-button"
                items={[
                  { label: 'Last opened', action: () => setSort('last opened') },
                  { label: 'Name', action: () => setSort('name') },
                ]}
              >
                {sort === 'last opened' ? 'Last opened' : 'Name'}
                <Artwork name="caret" size={16} />
              </MenuButton>
              <span className="view-separator" aria-hidden="true" />
              {(['list', 'grid'] as const).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className="icon-button"
                  aria-label={choice === 'list' ? 'List view' : 'Grid view'}
                  aria-pressed={view === choice}
                  onClick={() => {
                    setView(choice);
                    try {
                      localStorage.setItem(VIEW_KEY, choice);
                    } catch (cause) {
                      report(cause);
                    }
                  }}
                >
                  <Artwork name={choice === 'list' ? 'list' : 'tiles'} size={18} />
                </button>
              ))}
            </>
          )}
          <input
            type="file"
            ref={picker}
            multiple
            hidden
            onChange={(e) => {
              upload(Array.from(e.currentTarget.files ?? []));
              e.currentTarget.value = '';
            }}
          />
          <button type="button" className="upload" onClick={() => picker.current?.click()}>
            <Artwork name="upload" size={16} />
            Upload
          </button>
        </div>
        {error !== undefined && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {listed === undefined ? null : listed.length === 0 ? (
          <p className="empty">
            {files?.length === 0 && query === '' && kind[0] === 'all'
              ? 'No files yet'
              : 'No files match'}
          </p>
        ) : (
          <FileList
            files={listed}
            view={view}
            sort={sort}
            actions={{
              rename: (file, name) => void rename(file, name).catch(report),
              copy: (file) => void copy(file).catch(report),
              download: (file) => void downloadFile(file.id).catch(report),
              remove: setToDelete,
            }}
          />
        )}
        <ServerFileList files={elsewhere} report={report} />
      </main>
      {account !== undefined && toBackUp.length > 0 && (
        <BackupDialog
          accountId={account.id}
          files={toBackUp}
          backedUp={(file) => {
            setFiles((now) => now?.map((entry) => (entry.id === file.id ? file : entry)));
            void listServerFiles().then((answer) => {
              if (answer.ok) setServerFiles({ account: account.id, files: answer.value });
            });
          }}
          close={() => setBackupDone(account.id)}
        />
      )}
      {toDelete !== undefined && (
        <DeleteDialog
          file={toDelete}
          onDelete={() => remove(toDelete)}
          onClose={() => setToDelete(undefined)}
        />
      )}
      {dragging && (
        <div
          className="drop"
          popover="manual"
          aria-hidden="true"
          ref={(node) => node?.showPopover()}
        >
          Drop to upload
        </div>
      )}
      <div className="toast" role="status">
        {status}
      </div>
    </div>
  );
}
