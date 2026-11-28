// Where files are kept: in the browser, in IndexedDB. **This is the users' data**, and before
// there is a cloud copy nothing else has it. The database's shape is versioned like the
// engine's file (DB_VERSION and `upgrade`): a change to it needs an upgrade test for older data.

type Metadata = {
  id: string;
  name: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
  updatedAt: number;
  /** Absent on older records; use updatedAt until the first write. */
  lastOpenedAt?: number;
  /** Orders opens that land in the same clock tick. */
  openSequence?: number;
};

/** The document's file, as the engine writes it, or the original uploaded file. */
export type SheetFile = Metadata & { kind: 'sheet'; content: string };
export type UploadFile = Metadata & { kind: 'upload'; content: File };
export type FileRecord = SheetFile | UploadFile;

/** A spreadsheet's earlier state, kept for its Version History (since database version 4). */
export type VersionRecord = {
  id: string;
  fileId: string;
  /** When it was kept, in milliseconds since the epoch. */
  at: number;
  /** The workbook's file, as the engine wrote it then. */
  content: string;
};

/** What Version History lists of a version: all but its content. */
export type VersionInfo = { id: string; at: number; size: number };

const DB_NAME = 'usual-office';
const DB_VERSION = 4;
const FILES = 'files';
const OPEN_SEQUENCE = 'openSequence';
const VERSIONS = 'versions';
const BY_FILE = 'fileId';
const RECENT_STORES = [FILES, OPEN_SEQUENCE];

/**
 * How many versions a file keeps, and how much of their content: past either, the oldest go,
 * so that the storage the browser gives the app is not used up by history.
 */
export const MAX_VERSIONS = 50;
export const MAX_VERSION_BYTES = 20 * 1024 * 1024;

let opening: Promise<IDBDatabase> | undefined;
let upgradeBlocked = false;
const upgradeListeners = new Set<() => void>();

export function isUpgradeBlocked(): boolean {
  return upgradeBlocked;
}

export function subscribeToUpgrade(listener: () => void): () => void {
  upgradeListeners.add(listener);
  return () => upgradeListeners.delete(listener);
}

function setUpgradeBlocked(blocked: boolean) {
  if (upgradeBlocked === blocked) return;
  upgradeBlocked = blocked;
  for (const listener of upgradeListeners) listener();
}

function upgrade(db: IDBDatabase, from: number): void {
  if (from < 1) db.createObjectStore(FILES, { keyPath: 'id' });
  // V1 spreadsheets and V2 spreadsheets/uploads stay in place. Records without
  // lastOpenedAt or an open sequence are readable without rewriting their content.
  if (from < 3) db.createObjectStore(OPEN_SEQUENCE, { autoIncrement: true });
  // V4 adds a file's versions beside it; the files themselves are unchanged.
  if (from < 4) db.createObjectStore(VERSIONS, { keyPath: 'id' }).createIndex(BY_FILE, BY_FILE);
}

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.addEventListener('upgradeneeded', (event) => upgrade(request.result, event.oldVersion));
    // Keep this request pending so closing the other tab lets it finish without a retry.
    request.addEventListener('blocked', () => setUpgradeBlocked(true));
    request.addEventListener('success', () => {
      const db = request.result;
      db.addEventListener('versionchange', () => {
        db.close();
        opening = undefined;
      });
      setUpgradeBlocked(false);
      resolve(db);
    });
    request.addEventListener('error', () => {
      opening = undefined;
      setUpgradeBlocked(false);
      reject(request.error);
    });
  });
  return opening;
}

async function run<T>(
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => () => T,
  stores = [FILES],
) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const result = fn(tx);
    tx.addEventListener('complete', () => resolve(result()));
    tx.addEventListener('abort', () => reject(tx.error ?? new Error('File transaction aborted')));
  });
}

export function lastOpened(file: FileRecord): number {
  return file.lastOpenedAt ?? file.updatedAt;
}

export function listFiles(): Promise<FileRecord[]> {
  return run('readonly', (tx) => {
    const request = tx.objectStore(FILES).getAll();
    return () => request.result;
  });
}

function found<T>(file: T | undefined): T {
  if (file === undefined) throw new Error('There is no such file.');
  return file;
}

export async function readFile(id: string): Promise<FileRecord> {
  return found(
    await run('readonly', (tx) => {
      const request: IDBRequest<FileRecord | undefined> = tx.objectStore(FILES).get(id);
      return () => request.result;
    }),
  );
}

/** Read and write in one transaction so another tab's save cannot be lost. */
function changeFile<T>(
  id: string,
  change: (file: FileRecord, tx: IDBTransaction) => T,
  stores?: string[],
) {
  return run(
    'readwrite',
    (tx) => {
      let result: T | undefined;
      const request: IDBRequest<FileRecord | undefined> = tx.objectStore(FILES).get(id);
      request.addEventListener('success', () => {
        if (request.result !== undefined) result = change(request.result, tx);
      });
      return () => result;
    },
    stores,
  );
}

export async function updateFile(
  id: string,
  changes: { name?: string; content?: string },
): Promise<FileRecord> {
  const result = await changeFile(id, (current, tx) => {
    if (changes.content !== undefined) {
      if (current.kind !== 'sheet') return 'not a spreadsheet' as const;
      current.content = changes.content;
    }
    current.lastOpenedAt ??= current.updatedAt;
    current.updatedAt = Date.now();
    if (changes.name !== undefined) current.name = changes.name;
    tx.objectStore(FILES).put(current);
    return current;
  });
  if (result === 'not a spreadsheet') throw new Error('Only spreadsheets can be edited.');
  return found(result);
}

// Generate the tie-breaker in the same transaction as the file write, across tabs. Deleting
// the generated entry leaves the store empty without resetting its key generator.
function writeOpened(tx: IDBTransaction, file: FileRecord, isNew: boolean) {
  const sequence = tx.objectStore(OPEN_SEQUENCE);
  const key = sequence.add(0);
  key.addEventListener('success', () => {
    if (typeof key.result !== 'number') throw new Error('Expected an auto-incremented key');
    sequence.delete(key.result);
    file.lastOpenedAt = Date.now();
    file.openSequence = key.result;
    const files = tx.objectStore(FILES);
    if (isNew) files.add(file);
    else files.put(file);
  });
}

export function openFile(id: string): Promise<FileRecord | undefined> {
  return changeFile(
    id,
    (file, tx) => {
      writeOpened(tx, file, false);
      return file;
    },
    RECENT_STORES,
  );
}

export async function createSpreadsheet(content: string): Promise<SheetFile> {
  const now = Date.now();
  const file: SheetFile = {
    id: crypto.randomUUID(),
    kind: 'sheet',
    name: 'Untitled spreadsheet',
    content,
    createdAt: now,
    updatedAt: now,
  };
  await addFiles([file]);
  return file;
}

export async function copyFile(id: string): Promise<FileRecord> {
  return found(
    await changeFile(
      id,
      (source, tx) => {
        const now = Date.now();
        const copy = {
          ...source,
          id: crypto.randomUUID(),
          name: `Copy of ${source.name}`,
          createdAt: now,
          updatedAt: now,
        };
        writeOpened(tx, copy, true);
        return copy;
      },
      RECENT_STORES,
    ),
  );
}

/** Adds a new batch atomically, marking each file as opened. */
export async function addFiles(files: readonly FileRecord[]): Promise<void> {
  await run(
    'readwrite',
    (tx) => {
      for (const file of files) writeOpened(tx, file, true);
      return () => undefined;
    },
    RECENT_STORES,
  );
}

export async function deleteFile(id: string): Promise<void> {
  await run(
    'readwrite',
    (tx) => {
      tx.objectStore(FILES).delete(id);
      // Its versions go with it, in the same transaction.
      const versions = tx.objectStore(VERSIONS);
      const keys = versions.index(BY_FILE).getAllKeys(id);
      keys.addEventListener('success', () => {
        for (const key of keys.result) versions.delete(key);
      });
      return () => undefined;
    },
    [FILES, VERSIONS],
  );
}

/** The size of a version's content, as stored: UTF-16, two bytes a character. */
const sizeOf = (content: string) => content.length * 2;

/** A file's versions, newest first, without their content. */
export function listVersions(fileId: string): Promise<VersionInfo[]> {
  return run(
    'readonly',
    (tx) => {
      const request: IDBRequest<VersionRecord[]> = tx
        .objectStore(VERSIONS)
        .index(BY_FILE)
        .getAll(fileId);
      return () =>
        request.result
          .map(({ id, at, content }) => ({ id, at, size: sizeOf(content) }))
          .toSorted((a, b) => b.at - a.at);
    },
    [VERSIONS],
  );
}

export async function readVersion(id: string): Promise<VersionRecord> {
  return found(
    await run(
      'readonly',
      (tx) => {
        const request: IDBRequest<VersionRecord | undefined> = tx.objectStore(VERSIONS).get(id);
        return () => request.result;
      },
      [VERSIONS],
    ),
  );
}

/**
 * Keeps a version of a file's content, unless it is the newest version's already; then drops
 * the oldest past `MAX_VERSIONS` and `MAX_VERSION_BYTES` (the newest is always kept). Returns
 * the version kept, or `undefined` when there was nothing new to keep.
 */
export function addVersion(
  fileId: string,
  content: string,
  at = Date.now(),
): Promise<VersionRecord | undefined> {
  return run(
    'readwrite',
    (tx) => {
      let added: VersionRecord | undefined;
      const versions = tx.objectStore(VERSIONS);
      const request: IDBRequest<VersionRecord[]> = versions.index(BY_FILE).getAll(fileId);
      request.addEventListener('success', () => {
        const kept = request.result.toSorted((a, b) => b.at - a.at);
        if (kept[0]?.content === content) return;
        added = { id: crypto.randomUUID(), fileId, at, content };
        versions.add(added);
        let bytes = sizeOf(content);
        let count = 1;
        for (const version of kept) {
          bytes += sizeOf(version.content);
          count++;
          if (count > MAX_VERSIONS || bytes > MAX_VERSION_BYTES) versions.delete(version.id);
        }
      });
      return () => added;
    },
    [VERSIONS],
  );
}

/**
 * Asks the browser not to clear the app's storage when space runs low. Without it, a browser
 * may delete the files of a site that is not used for a while.
 */
export async function keepStorage(): Promise<void> {
  await navigator.storage?.persist?.();
}
