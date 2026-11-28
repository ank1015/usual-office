// Where files are kept: in the browser, in IndexedDB. **This is the users' data**, and before
// there is a cloud copy nothing else has it. The database's shape is versioned like the
// engine's file (DB_VERSION and `upgrade`): a change to it needs an upgrade test for older data.

export type FileKind = 'sheet';

export type FileRecord = {
  id: string;
  kind: FileKind;
  name: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
  updatedAt: number;
  /** Absent on older records; use updatedAt until the first write. */
  lastOpenedAt?: number;
  /** Orders opens that land in the same clock tick. */
  openSequence?: number;
  /** The document's file, as the engine writes it. */
  content: string;
};

const DB_NAME = 'usual-office';
const DB_VERSION = 3;
const FILES = 'files';
const OPEN_SEQUENCE = 'openSequence';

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

function upgrade(db: IDBDatabase, from: number, tx: IDBTransaction): void {
  if (from < 1) db.createObjectStore(FILES, { keyPath: 'id' });
  if (from < 3) db.createObjectStore(OPEN_SEQUENCE, { autoIncrement: true });
  if (from === 1) {
    const request = tx.objectStore(FILES).openCursor();
    request.addEventListener('success', () => {
      const cursor = request.result;
      if (cursor === null) return;
      const file = cursor.value as FileRecord;
      cursor.update({ ...file, lastOpenedAt: lastOpened(file) });
      cursor.continue();
    });
  }
}

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.addEventListener('upgradeneeded', (event) => {
      const tx = request.transaction;
      if (tx === null) throw new Error('Database upgrade requires a transaction');
      upgrade(request.result, event.oldVersion, tx);
    });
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
      setUpgradeBlocked(false);
      reject(request.error);
    });
  });
  return opening;
}

async function run<T>(
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => IDBRequest<T>,
  stores = [FILES],
) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = fn(tx);
    tx.addEventListener('complete', () => resolve(request.result));
    tx.addEventListener('error', () => reject(tx.error));
    tx.addEventListener('abort', () => reject(tx.error ?? new Error('File transaction aborted')));
  });
}

export function lastOpened(file: FileRecord): number {
  return file.lastOpenedAt ?? file.updatedAt;
}

export function listFiles(): Promise<FileRecord[]> {
  return run('readonly', (tx) => tx.objectStore(FILES).getAll());
}

export function getFile(id: string): Promise<FileRecord | undefined> {
  return run('readonly', (tx) => tx.objectStore(FILES).get(id));
}

async function withFile(
  id: string,
  write: (file: FileRecord, tx: IDBTransaction) => void,
  stores?: string[],
): Promise<FileRecord> {
  const file = await run<FileRecord | undefined>(
    'readwrite',
    (tx) => {
      const request: IDBRequest<FileRecord | undefined> = tx.objectStore(FILES).get(id);
      request.addEventListener('success', () => {
        if (request.result !== undefined) write(request.result, tx);
      });
      return request;
    },
    stores,
  );
  if (file === undefined) throw new Error('There is no such file.');
  return file;
}

type FileChanges = Partial<Pick<FileRecord, 'name' | 'content' | 'updatedAt'>>;

/** Updates just the given fields, without replacing metadata from another tab or reviving a deletion. */
export function updateFile(id: string, changes: FileChanges): Promise<FileRecord> {
  return withFile(id, (file, tx) => {
    Object.assign(file, { lastOpenedAt: lastOpened(file) }, changes);
    tx.objectStore(FILES).put(file);
  });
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
  return key;
}

export async function markOpened(id: string): Promise<void> {
  await withFile(id, (file, tx) => writeOpened(tx, file, false), [FILES, OPEN_SEQUENCE]);
}

function newFile(kind: FileKind, name: string, content: string): FileRecord {
  const now = Date.now();
  return { id: crypto.randomUUID(), kind, name, content, createdAt: now, updatedAt: now };
}

export async function createSpreadsheet(content: string): Promise<FileRecord> {
  const file = newFile('sheet', 'Untitled spreadsheet', content);
  await run('readwrite', (tx) => writeOpened(tx, file, true), [FILES, OPEN_SEQUENCE]);
  return file;
}

export async function copyFile(id: string): Promise<FileRecord> {
  let copy: FileRecord | undefined;
  await withFile(
    id,
    (source, tx) => {
      copy = newFile(source.kind, `Copy of ${source.name}`, source.content);
      writeOpened(tx, copy, true);
    },
    [FILES, OPEN_SEQUENCE],
  );
  if (copy === undefined) throw new Error('The file was not copied.');
  return copy;
}

export async function deleteFile(id: string): Promise<void> {
  await run('readwrite', (tx) => tx.objectStore(FILES).delete(id));
}

/**
 * Asks the browser not to clear the app's storage when space runs low. Without it, a browser
 * may delete the files of a site that is not used for a while.
 */
export async function keepStorage(): Promise<void> {
  await navigator.storage?.persist?.();
}
