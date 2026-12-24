export const COLLECTION_DB_NAME = 'bookshelf-beaver';
export const COLLECTION_DB_VERSION = 1;

export const TITLES_STORE = 'titles';
export const LISTS_STORE = 'lists';
export const META_STORE = 'meta';
export const SAFETY_SNAPSHOTS_STORE = 'safetySnapshots';

export function openCollectionDb(
  name = COLLECTION_DB_NAME,
  version = COLLECTION_DB_VERSION,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }

    const request = idb.open(name, version);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TITLES_STORE)) {
        db.createObjectStore(TITLES_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LISTS_STORE)) {
        db.createObjectStore(LISTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
      if (!db.objectStoreNames.contains(SAFETY_SNAPSHOTS_STORE)) {
        db.createObjectStore(SAFETY_SNAPSHOTS_STORE, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error ?? new Error('Failed to open IndexedDB database.'));
    };

    request.onblocked = () => {
      reject(new Error('IndexedDB database upgrade is blocked by another open tab.'));
    };
  });
}

export function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

export function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

export async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openCollectionDb();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}
