import { Workbook } from '@usual-office/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { downloadFile, importFile } from '../file/transfer.ts';
import { navigate } from '../route.ts';
import {
  deleteFile,
  type FileRecord,
  keepStorage,
  listFiles,
  putFile,
  putFiles,
  readFile,
  updateFile,
} from '../storage.ts';
import { kindOf, lastOpened } from './files.ts';
import { FileTable } from './FileTable.tsx';
import { Icon } from './Icons.tsx';
import { Menu } from './Menu.tsx';
import { useFileDrop } from './useFileDrop.ts';
import './workspace.css';

const kinds = [
  ['all', 'All kinds'],
  ['spreadsheets', 'Spreadsheets'],
  ['documents', 'Documents'],
  ['presentations', 'Presentations'],
  ['other files', 'Other files'],
] as const;
const sorts = [
  ['last opened', 'Last opened'],
  ['name', 'Name'],
] as const;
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
  const [kind, setKind] = useState<(typeof kinds)[number]>(kinds[0]);
  const [sort, setSort] = useState<(typeof sorts)[number]>(sorts[0]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const report = useCallback((cause: unknown) => {
    setError(cause instanceof Error ? cause.message : String(cause));
  }, []);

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
      (cause: unknown) => {
        if (live) report(cause);
      },
    );
    return () => {
      live = false;
    };
  }, [add, report]);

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
      void storeUploads().catch(report);
    },
    [add, report],
  );
  const dragging = useFileDrop(upload);

  async function copy(id: string) {
    const current = await readFile(id);
    const now = Date.now();
    const duplicate = {
      ...current,
      id: crypto.randomUUID(),
      name: `Copy of ${current.name}`,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    };
    await putFile(duplicate);
    add([duplicate]);
  }

  async function rename(id: string, name: string) {
    add([await updateFile(id, { name })]);
  }

  async function remove(file: FileRecord) {
    if (!window.confirm(`Delete "${file.name}"? It cannot be brought back.`)) return;
    await deleteFile(file.id);
    setFiles((now) => now?.filter((item) => item.id !== file.id));
  }

  const listed = files
    ?.filter(
      (file) =>
        (kind[0] === 'all' || kindOf(file) === kind[0]) &&
        file.name.toLowerCase().includes(query.toLowerCase()),
    )
    .toSorted(
      sort[0] === 'last opened'
        ? (a, b) => lastOpened(b) - lastOpened(a) || compareName(a, b)
        : compareName,
    );

  return (
    <div className="workspace">
      <header className="bar">
        <h1>Usual Office</h1>
        <input
          type="search"
          aria-label="Search files"
          placeholder="Search"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        <button type="button" className="primary" onClick={() => void createSheet().catch(report)}>
          New spreadsheet
        </button>
      </header>
      <main>
        <div className="files-head">
          <h2>Files</h2>
          <Menu
            name="Kind"
            label={`Kind: ${kind[0]}`}
            items={kinds.map((choice) => ({ label: choice[1], run: () => setKind(choice) }))}
          >
            {kind[1]}
            <Icon name="caret" />
          </Menu>
          <Menu
            name="Sort"
            label={`Sort: ${sort[0]}`}
            items={sorts.map((choice) => ({ label: choice[1], run: () => setSort(choice) }))}
          >
            {sort[1]}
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
          <button type="button" className="upload" onClick={() => picker.current?.click()}>
            <Icon name="upload" />
            Upload
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {listed === undefined ? null : listed.length === 0 ? (
          <p className="empty">{files?.length === 0 ? 'No files yet' : 'No files match'}</p>
        ) : (
          <FileTable
            files={listed}
            onRename={(id, name) => void rename(id, name).catch(report)}
            onCopy={(id) => void copy(id).catch(report)}
            onDownload={(id) => void downloadFile(id).catch(report)}
            onDelete={(file) => void remove(file).catch(report)}
          />
        )}
      </main>
      {dragging && (
        <div
          className="drop"
          popover="manual"
          aria-hidden="true"
          ref={(node) => {
            node?.showPopover();
          }}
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
