import type { FileRecord } from '../storage.ts';

const extensions = {
  spreadsheets: ['usheet', 'xlsx', 'xlsm', 'xls', 'ods', 'csv', 'tsv'],
  documents: ['docx', 'doc', 'odt', 'rtf', 'txt', 'md'],
  presentations: ['pptx', 'ppt', 'odp'],
};

export type Kind = keyof typeof extensions | 'other files';

export function kindOf(file: FileRecord): Kind {
  if (file.kind === 'sheet') return 'spreadsheets';
  const dot = file.name.lastIndexOf('.');
  if (dot === -1) return 'other files';
  const suffix = file.name.slice(dot + 1).toLowerCase();
  if (extensions.spreadsheets.includes(suffix)) return 'spreadsheets';
  if (extensions.documents.includes(suffix)) return 'documents';
  if (extensions.presentations.includes(suffix)) return 'presentations';
  return 'other files';
}

export const lastOpened = (file: FileRecord) => file.lastOpenedAt ?? file.updatedAt;

const encoder = new TextEncoder();

export function sizeOf(file: FileRecord): string {
  const bytes = file.kind === 'sheet' ? encoder.encode(file.content).byteLength : file.content.size;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
