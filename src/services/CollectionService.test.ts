import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_LISTS, SEED_TITLES } from '../data/seed';
import type { List, Title } from '../domain/types';
import {
  CollectionService,
  DEFAULT_SHELVES,
  generateId,
} from './CollectionService';
import {
  COLLECTION_DB_NAME,
  COLLECTION_DB_VERSION,
  SAFETY_SNAPSHOTS_STORE,
  openCollectionDb,
} from './idb';

/**
 * Minimal in-memory IndexedDB stub supporting the subset of IDB APIs used by
 * CollectionService (open, createObjectStore, transaction, get/put/clear/getAll).
 */
function createMemoryIndexedDB() {
  const databases = new Map<
    string,
    { version: number; stores: Map<string, Map<string, unknown>>; keyPaths: Map<string, string | undefined> }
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
      name: COLLECTION_DB_NAME,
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
              const origSuccess = req.onsuccess;
              void origSuccess;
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
                track(() =>
                  Array.from(store.values()).map((v) => structuredClone(v)),
                ),
              put: (value: unknown, key?: string) =>
                track(() => {
                  const kp = entry.keyPaths.get(name);
                  const k = key ?? (kp ? String((value as Record<string, unknown>)[kp]) : undefined);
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
      } = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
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

describe('CollectionService (IndexedDB)', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', createMemoryIndexedDB());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('seeds an empty IndexedDB on first load preserving legacy seed List IDs', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const state = await CollectionService.loadAll();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(state.titles).toEqual(SEED_TITLES);
    expect(state.lists).toEqual(SEED_LISTS);
    expect(state.shelves).toEqual(DEFAULT_SHELVES);
    expect(state.lists.map((l) => l.id)).toContain('shelf-favorites');
  });

  it('creates a dedicated safetySnapshots object store during database open', async () => {
    const db = await openCollectionDb(COLLECTION_DB_NAME, COLLECTION_DB_VERSION);
    expect(db.objectStoreNames.contains(SAFETY_SNAPSHOTS_STORE)).toBe(true);
    db.close();
  });

  it('persists titles, lists, and shelves across reloads in order', async () => {
    await CollectionService.loadAll();

    const customTitles: Title[] = [
      structuredClone(SEED_TITLES[1]),
      structuredClone(SEED_TITLES[0]),
    ];
    const customLists: List[] = [
      { id: 'list-b', name: 'Second', color: '#222222' },
      { id: 'list-a', name: 'First', color: '#111111' },
    ];
    const customShelves = ['Top Shelf', 'Bottom Bin'];

    await CollectionService.saveTitles(customTitles);
    await CollectionService.saveLists(customLists);
    await CollectionService.saveShelves(customShelves);

    const reloaded = await CollectionService.loadAll();

    expect(reloaded.titles).toEqual(customTitles);
    expect(reloaded.lists).toEqual(customLists);
    expect(reloaded.shelves).toEqual(customShelves);
  });

  it('does not re-seed when all titles and lists are intentionally cleared', async () => {
    await CollectionService.loadAll();
    await CollectionService.saveTitles([]);
    await CollectionService.saveLists([]);
    await CollectionService.saveShelves([]);

    const reloaded = await CollectionService.loadAll();

    expect(reloaded.titles).toEqual([]);
    expect(reloaded.lists).toEqual([]);
    expect(reloaded.shelves).toEqual([]);
  });

  it('resets the collection back to seed data in IndexedDB', async () => {
    await CollectionService.saveTitles([structuredClone(SEED_TITLES[0])]);
    await CollectionService.saveLists([]);
    await CollectionService.saveShelves(['Only Shelf']);

    const reset = await CollectionService.resetToSeed();
    const reloaded = await CollectionService.loadAll();

    expect(reset).toEqual({
      titles: SEED_TITLES,
      lists: SEED_LISTS,
      shelves: DEFAULT_SHELVES,
    });
    expect(reloaded).toEqual(reset);
  });

  it('rejects cleanly when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);

    await expect(CollectionService.loadAll()).rejects.toThrow(/IndexedDB/i);
  });

  describe('factories and ids', () => {
    it('creates a holding with generated id and default acquiredAt date', () => {
      const h1 = CollectionService.createHolding({
        kind: 'physical',
        platformOrFormat: 'Hardcover',
        shelf: 'Office Shelf',
      });
      const h2 = CollectionService.createHolding({
        kind: 'digital',
        platformOrFormat: 'Kindle',
        acquiredAt: '2025-05-01',
      });

      expect(h1.id).toMatch(/^h-/);
      expect(h2.id).toMatch(/^h-/);
      expect(h1.id).not.toBe(h2.id);
      expect(h1.acquiredAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(h2.acquiredAt).toBe('2025-05-01');
      expect(h1.shelf).toBe('Office Shelf');
    });

    it('creates a list with trimmed fields and omits blank description', () => {
      const list = CollectionService.createList('  Sci-Fi Picks  ', '#336699', '  Space opera  ');
      expect(list.id).toMatch(/^list-/);
      expect(list.name).toBe('Sci-Fi Picks');
      expect(list.color).toBe('#336699');
      expect(list.description).toBe('Space opera');

      const blankDesc = CollectionService.createList('Empty Desc', '#000000', '   ');
      expect(blankDesc.description).toBeUndefined();
    });

    it('generateId uses the provided prefix', () => {
      const id = generateId('imp');
      expect(id).toMatch(/^imp-/);
    });
  });
});
