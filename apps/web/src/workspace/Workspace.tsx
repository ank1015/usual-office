import { Workbook } from '@usual-office/core';
import { useEffect, useState } from 'react';

import { hrefOf, navigate } from '../route.ts';
import { deleteFile, type FileRecord, keepStorage, listFiles, putFile } from '../storage.ts';

const KIND_NAMES: Record<FileRecord['kind'], string> = { sheet: 'Spreadsheet' };

async function createSheet() {
  using workbook = Workbook.create();
  const now = Date.now();
  const file: FileRecord = {
    id: crypto.randomUUID(),
    kind: 'sheet',
    name: 'Untitled spreadsheet',
    createdAt: now,
    updatedAt: now,
    content: workbook.toJson(),
  };
  await putFile(file);
  void keepStorage();
  navigate({ page: 'sheet', id: file.id });
}

/** Every file of the workspace, and making new ones. */
export function Workspace() {
  const [files, setFiles] = useState<FileRecord[] | undefined>();

  useEffect(() => {
    let live = true;
    void listFiles().then((listed) => {
      if (live) setFiles(listed);
    });
    return () => {
      live = false;
    };
  }, []);

  async function remove(file: FileRecord) {
    if (!window.confirm(`Delete "${file.name}"? It cannot be brought back.`)) return;
    await deleteFile(file.id);
    setFiles((now) => now?.filter((f) => f.id !== file.id));
  }

  return (
    <div className="workspace">
      <header className="bar">
        <h1>Usual Office</h1>
        <button type="button" className="primary" onClick={() => void createSheet()}>
          New spreadsheet
        </button>
      </header>
      <main>
        {files === undefined ? null : files.length === 0 ? (
          <p className="empty">No files yet.</p>
        ) : (
          <table className="files" aria-label="Files">
            <thead>
              <tr>
                <th>Name</th>
                <th>Kind</th>
                <th>Changed</th>
                <th>
                  <span className="hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {files.map((file) => (
                <tr key={file.id}>
                  <td>
                    <a href={hrefOf({ page: 'sheet', id: file.id })}>{file.name}</a>
                  </td>
                  <td>{KIND_NAMES[file.kind]}</td>
                  <td>{new Date(file.updatedAt).toLocaleString()}</td>
                  <td>
                    <button
                      type="button"
                      aria-label={`Delete ${file.name}`}
                      onClick={() => void remove(file)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
    </div>
  );
}
