import { CoreError, type Envelope, Workbook } from '@usual-office/core';

import { type FileRecord, readSheet } from '../storage.ts';
import { opening } from './FilePage.tsx';

async function readWorkbook(file: File): Promise<string | undefined> {
  const bytes = await file.arrayBuffer();
  let json: string;
  try {
    json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) return undefined; // Not UTF-8; keep the original bytes.
    throw error;
  }
  try {
    using workbook = Workbook.fromJson(json);
    return workbook.toJson();
  } catch (error) {
    if (error instanceof CoreError && ['invalid_file', 'newer_file'].includes(error.code)) {
      return undefined;
    }
    throw error;
  }
}

export async function importFile(file: File, now: number): Promise<FileRecord> {
  const metadata = {
    id: crypto.randomUUID(),
    name: file.name,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
  };
  if (file.name.toLowerCase().endsWith('.usheet')) {
    const content = await readWorkbook(file);
    if (content !== undefined) {
      return {
        ...metadata,
        kind: 'sheet',
        name: file.name.slice(0, -7) || 'Untitled spreadsheet',
        content,
      };
    }
  }
  return { ...metadata, kind: 'upload', content: file };
}

export async function downloadFile(id: string): Promise<void> {
  const { file, changes } = await readSheet(id);
  const url = URL.createObjectURL(
    file.kind === 'sheet'
      ? new Blob([current(file.content, changes)], { type: 'application/json' })
      : file.content,
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = file.kind === 'sheet' ? `${file.name}.usheet` : file.content.name;
  // Do not use the file's MIME type to render uploads in the app: only offer them as downloads.
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** A spreadsheet's file as it is now: its saved copy with the changes after it. */
function current(content: string, changes: Envelope[]): string {
  if (changes.length === 0) return content;
  using workbook = opening(content, changes);
  return workbook.toJson();
}
