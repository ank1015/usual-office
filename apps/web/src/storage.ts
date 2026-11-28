// Where files are kept: in the browser, in IndexedDB. **This is the users' data**, and before
// there is a cloud copy nothing else has it. The database's shape is versioned like the
// engine's file (DB_VERSION and `upgrade`): a change to it is a new version that upgrades every
// earlier one, and needs a person's review.

type Metadata = {
  id: string;
  name: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
  updatedAt: number;
  /** Missing on files written before the workspace tracked opens. */
  lastOpenedAt?: number;
};

export type SheetFile = Metadata & { kind: 'sheet'; content: string };
export type UploadFile = Metadata & { kind: 'upload'; content: File };
export type FileRecord = SheetFile | UploadFile;

const DB_NAME = 'usual-office';
const DB_VERSION = 2;
const FILES = 'files';

let opening: Promise<IDBDatabase> | undefined;

function upgrade(db: IDBDatabase, from: number): void {
  if (from < 1) db.createObjectStore(FILES, { keyPath: 'id' });
  // Version 2 adds uploads and optional lastOpenedAt in the same store. Version 1
  // spreadsheets already have the right shape; their updatedAt stands in for lastOpenedAt.
}

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.addEventListener('upgradeneeded', (event) => upgrade(request.result, event.oldVersion));
    request.addEventListener('success', () => {
      const db = request.result;
      db.addEventListener('versionchange', () => {
        db.close();
        opening = undefined;
      });
      resolve(db);
    });
    request.addEventListener('error', () => {
      opening = undefined;
      reject(request.error);
    });
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => () => T) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(FILES, mode);
    const result = fn(tx.objectStore(FILES));
    tx.addEventListener('complete', () => resolve(result()));
    tx.addEventListener('abort', () => reject(tx.error));
  });
}

export async function listFiles(): Promise<FileRecord[]> {
  return run<FileRecord[]>('readonly', (store) => {
    const request = store.getAll();
    return () => request.result;
  });
}

/** Opens a file and records the visit without rewriting content from a stale snapshot. */
export async function openFile(id: string): Promise<FileRecord | undefined> {
  return run('readwrite', (store) => {
    const request: IDBRequest<FileRecord | undefined> = store.get(id);
    request.addEventListener('success', () => {
      const file = request.result;
      if (file !== undefined) {
        file.lastOpenedAt = Date.now();
        store.put(file);
      }
    });
    return () => request.result;
  });
}

/** Writes a batch atomically, in place of any files with those IDs. */
export async function putFiles(files: readonly FileRecord[]): Promise<void> {
  await run('readwrite', (store) => {
    for (const file of files) store.put(file);
    return () => undefined;
  });
}

export function putFile(file: FileRecord): Promise<void> {
  return putFiles([file]);
}

export async function deleteFile(id: string): Promise<void> {
  await run('readwrite', (store) => {
    store.delete(id);
    return () => undefined;
  });
}

/**
 * Asks the browser not to clear the app's storage when space runs low. Without it, a browser
 * may delete the files of a site that is not used for a while.
 */
export async function keepStorage(): Promise<void> {
  await navigator.storage?.persist?.();
}
