import { Workbook } from '@usual-office/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { importFile } from '../file/transfer.ts';
import { navigate } from '../route.ts';
import {
  deleteFile,
  type FileRecord,
  keepStorage,
  listFiles,
  putFile,
  putFiles,
} from '../storage.ts';
import { type Kind, kindOf, lastOpened } from './files.ts';
import { FileTable } from './FileTable.tsx';
import { FileIcon, Icon } from './Icons.tsx';
import { Menu } from './Menu.tsx';
import { useFileDrop } from './useFileDrop.ts';
import logo from './logo.svg';
import './workspace.css';

const kinds = {
  all: 'All kinds',
  spreadsheets: 'Spreadsheets',
  documents: 'Documents',
  presentations: 'Presentations',
  'other files': 'Other files',
} satisfies Record<'all' | Kind, string>;
const sorts = { 'last opened': 'Last opened', name: 'Name' };
const compareName = (a: FileRecord, b: FileRecord) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'accent' }) || a.id.localeCompare(b.id);

async function createSheet() {
  using workbook = Workbook.create();
  const now = Date.now();
  const id = crypto.randomUUID();
  await putFile({
    id,
    kind: 'sheet',
    name: 'Untitled spreadsheet',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    content: workbook.toJson(),
  });
  navigate({ page: 'sheet', id });
  await keepStorage();
}

/** Every file of the workspace, and making new ones. */
export function Workspace() {
  const [files, setFiles] = useState<FileRecord[]>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<keyof typeof kinds>('all');
  const [sort, setSort] = useState<keyof typeof sorts>('last opened');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<string>();
  const [deleting, setDeleting] = useState<FileRecord>();
  const picker = useRef<HTMLInputElement>(null);
  const confirmDelete = useRef<HTMLDialogElement>(null);

  const add = useCallback((added: FileRecord[]) => {
    const ids = new Set(added.map((file) => file.id));
    setFiles((current) => [...added, ...(current ?? []).filter((file) => !ids.has(file.id))]);
  }, []);

  useEffect(() => {
    let live = true;
    void listFiles().then(
      (listed) => {
        if (live) add(listed);
      },
      () => {
        if (live) setError('Could not read files from storage.');
      },
    );
    return () => {
      live = false;
    };
  }, [add]);

  const upload = useCallback(
    (chosen: File[]) => {
      if (chosen.length === 0) return;
      setStatus('');
      setError('');
      async function storeUploads() {
        const now = Date.now();
        const added = await Promise.all(chosen.map((file) => importFile(file, now)));
        await putFiles(added);
        add(added);
        setStatus(
          chosen.length === 1 ? `Uploaded ${chosen[0]?.name}` : `${chosen.length} files uploaded`,
        );
        await keepStorage();
      }
      void storeUploads().catch(() => setError('Could not finish uploading files.'));
    },
    [add],
  );
  const dragging = useFileDrop(upload);

  useEffect(() => {
    if (deleting !== undefined) confirmDelete.current?.showModal();
  }, [deleting]);

  async function save(file: FileRecord) {
    await putFile(file);
    add([file]);
  }

  function copy(file: FileRecord) {
    const now = Date.now();
    void save({
      ...file,
      id: crypto.randomUUID(),
      name: `Copy of ${file.name}`,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    }).catch(() => setError('Could not copy the file.'));
  }

  async function remove(file: FileRecord) {
    await deleteFile(file.id);
    setFiles((now) => now?.filter((item) => item.id !== file.id));
  }

  const listed = files
    ?.filter(
      (file) =>
        (kind === 'all' || kindOf(file) === kind) &&
        file.name.toLowerCase().includes(query.toLowerCase()),
    )
    .toSorted(
      sort === 'last opened'
        ? (a, b) => lastOpened(b) - lastOpened(a) || compareName(a, b)
        : compareName,
    );

  return (
    <div className="workspace">
      <header>
        <h1>
          <img alt="" src={logo} width="24" height="24" />
          Usual Office
        </h1>
        <label className="search">
          <Icon name="search" size={18} />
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
        <div className="blanks">
          <button
            type="button"
            aria-label="New spreadsheet"
            onClick={() =>
              void createSheet().catch(() => setError('Could not create the spreadsheet.'))
            }
          >
            <span>
              <FileIcon kind="spreadsheets" size={36} />
            </span>
            Spreadsheet
          </button>
          <button type="button" aria-label="New document" aria-disabled="true" disabled>
            <span>
              <FileIcon kind="documents" size={36} />
            </span>
            Document
          </button>
          <button type="button" aria-label="New presentation" aria-disabled="true" disabled>
            <span>
              <FileIcon kind="presentations" size={36} />
            </span>
            Presentation
          </button>
        </div>
      </section>
      <main>
        <div className="files-head">
          <h2>Files</h2>
          <Menu
            name="Kind"
            label={`Kind: ${kind}`}
            items={Object.entries(kinds).map(([value, label]) => ({
              label,
              run: () => setKind(value as keyof typeof kinds),
            }))}
          >
            {kinds[kind]}
            <Icon name="caret" />
          </Menu>
          <Menu
            name="Sort"
            label={`Sort: ${sort}`}
            items={Object.entries(sorts).map(([value, label]) => ({
              label,
              run: () => setSort(value as keyof typeof sorts),
            }))}
          >
            {sorts[sort]}
            <Icon name="caret" />
          </Menu>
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
          <button type="button" className="outline-button" onClick={() => picker.current?.click()}>
            <Icon name="upload" />
            Upload
          </button>
        </div>
        {listed === undefined ? null : listed.length === 0 ? (
          <p className="empty">{files?.length === 0 ? 'No files yet' : 'No files match'}</p>
        ) : (
          <FileTable
            files={listed}
            grouped={sort === 'last opened'}
            renaming={renaming}
            onRename={(file) => setRenaming(file.id)}
            onName={(file, name) => {
              setRenaming(undefined);
              const trimmed = name?.trim();
              if (trimmed && file.name !== trimmed) {
                void save({
                  ...file,
                  name: trimmed,
                  lastOpenedAt: lastOpened(file),
                  updatedAt: Date.now(),
                }).catch(() => setError('Could not rename the file.'));
              }
            }}
            onCopy={copy}
            onDelete={setDeleting}
          />
        )}
      </main>
      <dialog
        ref={confirmDelete}
        aria-label={`Delete ${deleting?.name}?`}
        onClose={() => setDeleting(undefined)}
      >
        {deleting !== undefined && (
          <form method="dialog">
            <p>Delete {deleting.name}? It cannot be brought back.</p>
            <button type="submit" autoFocus>
              Cancel
            </button>{' '}
            <button
              type="submit"
              onClick={() =>
                void remove(deleting).catch(() => setError('Could not delete the file.'))
              }
            >
              Delete
            </button>
          </form>
        )}
      </dialog>
      {dragging && (
        <div className="drop" aria-hidden="true">
          Drop to upload
        </div>
      )}
      <div className="toast" role="status">
        {status}
      </div>
      {error && (
        <div className="toast problem" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
