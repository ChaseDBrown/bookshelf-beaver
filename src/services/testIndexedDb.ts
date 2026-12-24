/**
 * Minimal in-memory IndexedDB stub supporting the subset of IDB APIs used by
 * CollectionService and BackupService (open, createObjectStore, transaction, get/put/clear/getAll).
 */
export function createMemoryIndexedDB(): IDBFactory {
  const databases = new Map<
    string,
    {
      version: number;
      stores: Map<string, Map<string, unknown>>;
      keyPaths: Map<string, string | undefined>;
    }
  >();

  function makeRequest<T>(executor: () => T, onErr?: (err: unknown) => void): IDBRequest<T> {
    const req: {
      result: T | undefined;
      error: DOMException | null;
      onsuccess: ((ev: Event) => void) | null;
      onerror: ((ev: Event) => void) | null;
    } = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req } as unknown as Event);
      } catch (err) {
        req.error = err as DOMException;
        onErr?.(err);
        req.onerror?.({ target: req } as unknown as Event);
      }
    });
    return req as unknown as IDBRequest<T>;
  }

  function makeDbHandle(entry: {
    version: number;
    stores: Map<string, Map<string, unknown>>;
    keyPaths: Map<string, string | undefined>;
  }) {
    const db = {
      name: 'bookshelf-beaver',
      version: entry.version,
      objectStoreNames: {
        contains: (name: string) => entry.stores.has(name),
      },
      createObjectStore: (name: string, options?: IDBObjectStoreParameters) => {
        if (!entry.stores.has(name)) {
          entry.stores.set(name, new Map());
        }
        entry.keyPaths.set(name, typeof options?.keyPath === 'string' ? options.keyPath : undefined);
        return {} as IDBObjectStore;
      },
      transaction: (storeNames: string | string[]) => {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        const tx: {
          error: DOMException | null;
          oncomplete: (() => void) | null;
          onerror: (() => void) | null;
          onabort: (() => void) | null;
          objectStore: (name: string) => IDBObjectStore;
          _pending: number;
          _finished: boolean;
          _done: () => void;
        } = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          _pending: 0,
          _finished: false,
          _done() {
            if (tx._pending === 0 && !tx._finished) {
              tx._finished = true;
              queueMicrotask(() => {
                if (tx.error) tx.onerror?.();
                else tx.oncomplete?.();
              });
            }
          },
          objectStore(name: string) {
            if (!names.includes(name) || !entry.stores.has(name)) {
              throw new Error(`Object store "${name}" not found in transaction`);
            }
            const store = entry.stores.get(name)!;
            const track = <T>(fn: () => T) => {
              tx._pending++;
              const req = makeRequest(fn, (err) => {
                tx.error = err as DOMException;
              });
              queueMicrotask(() => {
                tx._pending--;
                tx._done();
              });
              return req;
            };
            return {
              get: (key: string) =>
                track(() => {
                  const val = store.get(key);
                  return val === undefined ? undefined : structuredClone(val);
                }),
              getAll: () =>
                track(() => Array.from(store.values()).map((v) => structuredClone(v))),
              put: (value: unknown, key?: string) =>
                track(() => {
                  const kp = entry.keyPaths.get(name);
                  const k =
                    key ?? (kp ? String((value as Record<string, unknown>)[kp]) : undefined);
                  if (k === undefined) throw new Error(`Missing key for store "${name}"`);
                  store.set(k, structuredClone(value));
                  return k;
                }),
              clear: () =>
                track(() => {
                  store.clear();
                  return undefined;
                }),
            } as unknown as IDBObjectStore;
          },
        };
        queueMicrotask(() => tx._done());
        return tx as unknown as IDBTransaction;
      },
      close: () => {},
    };
    return db as unknown as IDBDatabase;
  }

  return {
    open(name: string, version?: number) {
      const req: {
        result: IDBDatabase | undefined;
        error: DOMException | null;
        onsuccess: ((ev: Event) => void) | null;
        onerror: ((ev: Event) => void) | null;
        onupgradeneeded: ((ev: IDBVersionChangeEvent) => void) | null;
        onblocked: ((ev: Event) => void) | null;
      } = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        const existing = databases.get(name);
        const targetVersion = version ?? existing?.version ?? 1;
        const needsUpgrade = !existing || existing.version < targetVersion;
        const entry = existing ?? { version: targetVersion, stores: new Map(), keyPaths: new Map() };
        entry.version = targetVersion;
        databases.set(name, entry);
        const db = makeDbHandle(entry);
        req.result = db;
        if (needsUpgrade) {
          req.onupgradeneeded?.({ target: req } as unknown as IDBVersionChangeEvent);
        }
        req.onsuccess?.({ target: req } as unknown as Event);
      });
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}
