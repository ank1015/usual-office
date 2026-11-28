// The File menu: Excel's opens a menu, not a tab (see spec/reference/excel/23-file-menu.jpg).
// At its top, where the file is saved; then New ›, Open ›, Share ›, Create a Copy ›, Export ›,
// Print | Rename, Move File, Version History, Info ›, Options ›. What needs accounts or a cloud
// copy (Share, Move File, Version History) is there, greyed, as Excel shows what you cannot do.

import { Workbook } from '@usual-office/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { importFile } from '../../file/transfer.ts';
import { navigate } from '../../route.ts';
import { addFiles, type FileRecord, keepStorage, lastOpened, listFiles } from '../../storage.ts';
import { type Editor, useEditor } from '../editor.tsx';
import { type FileInfo, useFileInfo } from '../fileInfo.ts';
import { openPanel } from '../panels.ts';
import { Icon } from './Icon.tsx';
import type { MenuEntry } from './menu.tsx';
import './file-menu.css';

/** How many recent files Open lists, as Excel's. */
const RECENT = 10;

/**
 * The File menu's entries, made when it opens. The workspace's files are read again each time
 * it opens, for Open's recent files.
 */
export function useFileMenu(open: boolean): () => MenuEntry[] {
  const editor = useEditor();
  const file = useFileInfo();
  const [recent, setRecent] = useState<FileRecord[]>([]);
  // The editor is a new object each change; the files are read once per opening.
  const latest = useRef(editor);
  useLayoutEffect(() => {
    latest.current = editor;
  });
  useEffect(() => {
    if (!open) return;
    let live = true;
    void listFiles().then(
      (files) => {
        if (live) setRecent(files.toSorted((a, b) => lastOpened(b) - lastOpened(a)));
      },
      (cause: unknown) => {
        if (live) reportTo(latest.current, cause);
      },
    );
    return () => {
      live = false;
    };
  }, [open]);
  return () => fileMenu(editor, file, recent);
}

/** Shows what went wrong with the file where the editor shows a refused change. */
function reportTo(editor: Editor, cause: unknown) {
  // No operation was refused: `setCell` is what the editor names when it cannot say which.
  editor.setError({ operation: 'setCell', message: errorText(cause) });
}

function errorText(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** A file's name, made safe to save: what a file system refuses becomes `_`. */
function fileName(name: string, extension: string) {
  const safe = name.replaceAll(/[\\/:*?"<>|]/g, '_').trim() || 'Untitled spreadsheet';
  return `${safe}.${extension}`;
}

/** A CSV field, quoted when it must be. */
const quote = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** The open sheet as CSV, as it shows (Excel's CSV UTF-8, with its byte order mark). */
export function sheetCsv(editor: Editor): string {
  const cells = editor.workbook.cells(editor.sheet);
  const rows = new Map<number, Map<number, string>>();
  let lastCol = -1;
  for (const cell of cells) {
    if (cell.display === '') continue;
    let row = rows.get(cell.row);
    if (row === undefined) rows.set(cell.row, (row = new Map()));
    row.set(cell.col, cell.display);
    lastCol = Math.max(lastCol, cell.col);
  }
  const lastRow = Math.max(-1, ...rows.keys());
  const lines: string[] = [];
  for (let r = 0; r <= lastRow; r++) {
    const row = rows.get(r);
    const fields: string[] = [];
    for (let c = 0; c <= lastCol; c++) fields.push(quote(row?.get(c) ?? ''));
    lines.push(fields.join(','));
  }
  return `﻿${lines.join('\r\n')}${lines.length > 0 ? '\r\n' : ''}`;
}

async function addAndOpen(record: FileRecord, report: (cause: unknown) => void) {
  try {
    await addFiles([record]);
    void keepStorage().catch(report);
    navigate({ page: record.kind === 'sheet' ? 'sheet' : 'file', id: record.id });
  } catch (cause) {
    report(cause);
  }
}

function newSheetRecord(name: string, content: string): FileRecord {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    kind: 'sheet',
    name,
    content,
    createdAt: now,
    updatedAt: now,
  };
}

/** Opens the device's file picker; the file chosen is added to the workspace and opened. */
function openFromDevice(report: (cause: unknown) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.usheet,application/json';
  input.hidden = true;
  input.addEventListener('cancel', () => input.remove());
  input.addEventListener('change', () => {
    const chosen = input.files?.[0];
    input.remove();
    if (chosen === undefined) return;
    void importFile(chosen, Date.now()).then((record) => addAndOpen(record, report), report);
  });
  // In the page while the picker is open, as browsers expect of a file input.
  document.body.append(input);
  input.click();
}

function focusFileName() {
  const box = document.querySelector<HTMLInputElement>('input[aria-label="File name"]');
  box?.focus();
  box?.select();
}

function when(ms: number) {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function InfoCard({ file, sheets }: { file: FileInfo | undefined; sheets: number }) {
  const rows: [string, string][] = [
    ['Name', file?.name ?? ''],
    ['Location', 'This device'],
    ['Sheets', String(sheets)],
    ...(file === undefined
      ? []
      : ([
          ['Created', when(file.createdAt)],
          ['Modified', when(file.updatedAt)],
        ] as [string, string][])),
  ];
  return (
    <dl className="x-file-info" aria-label="File info">
      {rows.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function savedLine(status: string | undefined) {
  if (status === 'Saving…') return 'Saving to this device…';
  if (status === 'Not saved') return 'Not saved to this device';
  return 'Saved to this device';
}

export function fileMenu(
  editor: Editor,
  file: FileInfo | undefined,
  recent: FileRecord[],
): MenuEntry[] {
  const report = (cause: unknown) => reportTo(editor, cause);
  const name = file?.name ?? 'Untitled spreadsheet';
  const others = recent.filter((entry) => entry.id !== file?.id).slice(0, RECENT);
  return [
    {
      type: 'custom',
      label: 'Saved',
      render: () => (
        <div className="x-file-saved">
          <Icon icon={file?.status === 'Not saved' ? 'cloud-failed' : 'layout:device-saved'} />
          <span>{savedLine(file?.status)}</span>
        </div>
      ),
    },
    {
      label: 'New',
      icon: 'layout:new',
      submenu: () => [
        { type: 'heading', label: 'New' },
        {
          label: 'Blank workbook',
          icon: 'layout:workbook',
          run: () => {
            using workbook = Workbook.create();
            void addAndOpen(newSheetRecord('Untitled spreadsheet', workbook.toJson()), report);
          },
        },
      ],
    },
    {
      label: 'Open',
      icon: 'layout:open',
      submenu: () => [
        { type: 'heading', label: 'Recent' },
        ...(others.length === 0
          ? [{ label: 'No recent files', disabled: true }]
          : others.map((entry): MenuEntry => ({
              label: entry.name,
              icon: entry.kind === 'sheet' ? 'layout:recent-file' : 'layout:paper',
              run: () =>
                navigate({ page: entry.kind === 'sheet' ? 'sheet' : 'file', id: entry.id }),
            }))),
        { type: 'divider' },
        {
          label: 'Open from this device…',
          icon: 'layout:upload',
          run: () => openFromDevice(report),
        },
      ],
    },
    { type: 'divider' },
    { label: 'Share', icon: 'layout:share', disabled: true, submenu: [] },
    {
      label: 'Create a Copy',
      icon: 'layout:create-copy',
      submenu: () => [
        {
          label: 'Download a copy',
          icon: 'layout:download',
          run: () =>
            saveBlob(
              new Blob([editor.workbook.toJson()], { type: 'application/json' }),
              fileName(name, 'usheet'),
            ),
        },
        {
          label: 'Create a copy in the workspace',
          icon: 'layout:workspace-copy',
          run: () =>
            void addAndOpen(newSheetRecord(`Copy of ${name}`, editor.workbook.toJson()), report),
        },
      ],
    },
    {
      label: 'Export',
      icon: 'layout:export',
      submenu: () => [
        {
          label: 'Download as Workbook (.usheet)',
          icon: 'layout:download',
          run: () =>
            saveBlob(
              new Blob([editor.workbook.toJson()], { type: 'application/json' }),
              fileName(name, 'usheet'),
            ),
        },
        {
          label: 'Download as CSV UTF-8 (.csv)',
          icon: 'layout:csv',
          run: () =>
            saveBlob(
              new Blob([sheetCsv(editor)], { type: 'text/csv;charset=utf-8' }),
              fileName(
                `${name} - ${editor.sheets.find((s) => s.id === editor.sheet)?.name ?? ''}`,
                'csv',
              ),
            ),
        },
        // The browser's print saves PDFs: the print view hands it the pages.
        { label: 'Download as PDF (.pdf)', icon: 'layout:pdf', run: () => openPanel('print') },
      ],
    },
    { label: 'Print', icon: 'layout:print-blue', run: () => openPanel('print') },
    { type: 'divider' },
    { label: 'Rename', icon: 'layout:rename', run: focusFileName },
    { label: 'Move File', icon: 'layout:move-file', disabled: true },
    { label: 'Version History', icon: 'layout:version-history', disabled: true },
    {
      label: 'Info',
      icon: 'layout:info',
      submenu: () => [
        { type: 'heading', label: 'Info' },
        {
          type: 'custom',
          label: 'File info',
          render: () => <InfoCard file={file} sheets={editor.sheets.length} />,
        },
      ],
    },
    {
      label: 'Options',
      icon: 'layout:options',
      submenu: () => [
        { label: 'Regional format settings', icon: 'layout:regional', disabled: true },
      ],
    },
  ];
}
