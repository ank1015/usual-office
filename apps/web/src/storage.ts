// Where files are kept: in the browser, in IndexedDB. **This is the users' data**, and before
// there is a cloud copy nothing else has it. The database's shape is versioned like the
// engine's file (DB_VERSION and `upgrade`): a change to it is a new version that upgrades every
// earlier one, and needs a person's review.

export type FileKind = 'sheet';

export type FileRecord = {
  id: string;
  kind: FileKind;
  name: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
  updatedAt: number;
  /** The document's file, as the engine writes it. */
  content: string;
};

const DB_NAME = 'usual-office';
const DB_VERSION = 1;
const FILES = 'files';

let opening: Promise<IDBDatabase> | undefined;

function upgrade(db: IDBDatabase, from: number): void {
  if (from < 1) db.createObjectStore(FILES, { keyPath: 'id' });
}

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.addEventListener('upgradeneeded', (event) => upgrade(request.result, event.oldVersion));
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(FILES, mode);
    const request = fn(tx.objectStore(FILES));
    tx.addEventListener('complete', () => resolve(request.result));
    tx.addEventListener('error', () => reject(tx.error));
    tx.addEventListener('abort', () => reject(tx.error));
  });
}

/** Every file, the one changed last first. */
export async function listFiles(): Promise<FileRecord[]> {
  const files = await run<FileRecord[]>('readonly', (store) => store.getAll());
  return files.toSorted((a, b) => b.updatedAt - a.updatedAt);
}

export async function getFile(id: string): Promise<FileRecord | undefined> {
  return run<FileRecord | undefined>('readonly', (store) => store.get(id));
}

/** Writes a file, in place of the one with its ID. Resolves once it is stored. */
export async function putFile(file: FileRecord): Promise<void> {
  await run('readwrite', (store) => store.put(file));
}

export async function deleteFile(id: string): Promise<void> {
  await run('readwrite', (store) => store.delete(id));
}

/**
 * Asks the browser not to clear the app's storage when space runs low. Without it, a browser
 * may delete the files of a site that is not used for a while.
 */
export async function keepStorage(): Promise<void> {
  await navigator.storage?.persist?.();
}
