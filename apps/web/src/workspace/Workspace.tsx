import { Workbook } from '@usual-office/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { navigate } from '../route.ts';
import {
  deleteFile,
  type FileRecord,
  keepStorage,
  lastOpened,
  listFiles,
  putFile,
  updateFile,
} from '../storage.ts';
import { Artwork } from './Artwork.tsx';
import { FileList, type Sort, type View } from './FileList.tsx';
import { MenuButton } from './MenuButton.tsx';
import './workspace.css';

const VIEW_KEY = 'usual-office.workspace.view';
const NEW_KINDS = [
  { label: 'Spreadsheet', icon: 'sheet' },
  { label: 'Document', icon: 'doc' },
  { label: 'Presentation', icon: 'slides' },
] as const;

function newFile(name: string, content: string): FileRecord {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    kind: 'sheet',
    name,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    content,
  };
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
      <p>This file cannot be brought back.</p>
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
export function Workspace() {
  const [files, setFiles] = useState<FileRecord[]>();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('last opened');
  const [view, setView] = useState<View>(() =>
    localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list',
  );
  const [toDelete, setToDelete] = useState<FileRecord>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();

  const report = useCallback((cause: unknown) => {
    setError(cause instanceof Error ? cause.message : String(cause));
  }, []);

  useEffect(() => {
    let live = true;
    void listFiles().then(
      (listed) => {
        if (live) setFiles(listed);
      },
      (cause: unknown) => {
        if (live) report(cause);
      },
    );
    return () => {
      live = false;
    };
  }, [report]);

  async function createSheet() {
    setCreating(true);
    setError(undefined);
    try {
      using workbook = Workbook.create();
      const file = newFile('Untitled spreadsheet', workbook.toJson());
      await putFile(file);
      void keepStorage().catch(report);
      navigate({ page: 'sheet', id: file.id });
    } catch (cause) {
      report(cause);
      setCreating(false);
    }
  }

  async function rename(file: FileRecord, name: string) {
    const changes = { name, updatedAt: Date.now(), lastOpenedAt: lastOpened(file) };
    await updateFile(file.id, { name, updatedAt: changes.updatedAt });
    setFiles((now) =>
      now?.map((entry) => (entry.id === file.id ? { ...entry, ...changes } : entry)),
    );
  }

  async function copy(file: FileRecord) {
    const duplicate = newFile(`Copy of ${file.name}`, file.content);
    await putFile(duplicate);
    setFiles((now) => [duplicate, ...(now ?? [])]);
  }

  async function remove(file: FileRecord) {
    await deleteFile(file.id);
    setFiles((now) => now?.filter(({ id }) => id !== file.id));
  }

  const lower = query.toLocaleLowerCase();
  const collator = new Intl.Collator(navigator.languages, { sensitivity: 'accent' });
  const listed = files
    ?.filter(({ name }) => name.toLocaleLowerCase().includes(lower))
    .toSorted((a, b) =>
      sort === 'name' ? collator.compare(a.name, b.name) : lastOpened(b) - lastOpened(a),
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
              disabled={icon === 'sheet' && creating}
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
          {listed !== undefined && (files?.length !== 0 || query !== '') && (
            <>
              <MenuButton
                label={`Sort: ${sort}`}
                menuLabel="Sort"
                className="sort-button"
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
        </div>
        {error !== undefined && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {listed === undefined ? null : listed.length === 0 ? (
          <p className="empty">{query === '' ? 'No files yet' : 'No files match'}</p>
        ) : (
          <FileList
            files={listed}
            view={view}
            sort={sort}
            actions={{
              rename: (file, name) => void rename(file, name).catch(report),
              copy: (file) => void copy(file).catch(report),
              remove: setToDelete,
            }}
          />
        )}
      </main>
      {toDelete !== undefined && (
        <DeleteDialog
          file={toDelete}
          onDelete={() => remove(toDelete)}
          onClose={() => setToDelete(undefined)}
        />
      )}
    </div>
  );
}
