import { DEFAULT_SHELVES, SEED_LISTS, SEED_TITLES } from '../data/seed';
import type { Holding, List, Title } from '../domain/types';
import { generateId } from './id';
import {
  LISTS_STORE,
  META_STORE,
  TITLES_STORE,
  reqToPromise,
  txComplete,
  withDb,
} from './idb';

export { DEFAULT_SHELVES };

export interface CollectionState {
  titles: Title[];
  lists: List[];
  shelves: string[];
}

const META_INITIALIZED = 'initialized';
const META_SHELVES = 'shelves';
const META_TITLE_ORDER = 'titleOrder';
const META_LIST_ORDER = 'listOrder';

function applyOrder<T extends { id: string }>(items: T[], order: string[] | undefined): T[] {
  if (!order || order.length === 0) return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered: T[] = [];
  for (const id of order) {
    const item = byId.get(id);
    if (item) {
      ordered.push(item);
      byId.delete(id);
    }
  }
  for (const item of byId.values()) {
    ordered.push(item);
  }
  return ordered;
}

function cloneSeedState(): CollectionState {
  return {
    titles: structuredClone(SEED_TITLES),
    lists: structuredClone(SEED_LISTS),
    shelves: [...DEFAULT_SHELVES],
  };
}

function writeOrderedStore<T extends { id: string }>(
  tx: IDBTransaction,
  storeName: string,
  orderKey: string,
  items: T[],
): void {
  const store = tx.objectStore(storeName);
  store.clear();
  for (const item of items) {
    store.put(item);
  }
  tx.objectStore(META_STORE).put(items.map((item) => item.id), orderKey);
  tx.objectStore(META_STORE).put(true, META_INITIALIZED);
}

async function writeFullCollection(db: IDBDatabase, state: CollectionState): Promise<void> {
  const tx = db.transaction([TITLES_STORE, LISTS_STORE, META_STORE], 'readwrite');
  const done = txComplete(tx);

  writeOrderedStore(tx, TITLES_STORE, META_TITLE_ORDER, state.titles);
  writeOrderedStore(tx, LISTS_STORE, META_LIST_ORDER, state.lists);
  tx.objectStore(META_STORE).put(state.shelves, META_SHELVES);

  await done;
}

/**
 * Async service boundary for collection persistence backed by native browser IndexedDB.
 */
export const CollectionService = {
  async loadAll(): Promise<CollectionState> {
    return withDb(async (db) => {
      const tx = db.transaction([TITLES_STORE, LISTS_STORE, META_STORE], 'readonly');
      const done = txComplete(tx);
      const [initialized, titles, lists, shelves, titleOrder, listOrder] = await Promise.all([
        reqToPromise<boolean | undefined>(tx.objectStore(META_STORE).get(META_INITIALIZED)),
        reqToPromise<Title[]>(tx.objectStore(TITLES_STORE).getAll()),
        reqToPromise<List[]>(tx.objectStore(LISTS_STORE).getAll()),
        reqToPromise<string[] | undefined>(tx.objectStore(META_STORE).get(META_SHELVES)),
        reqToPromise<string[] | undefined>(tx.objectStore(META_STORE).get(META_TITLE_ORDER)),
        reqToPromise<string[] | undefined>(tx.objectStore(META_STORE).get(META_LIST_ORDER)),
      ]);
      await done;

      if (!initialized) {
        const seed = cloneSeedState();
        await writeFullCollection(db, seed);
        return seed;
      }

      return {
        titles: applyOrder(titles, titleOrder),
        lists: applyOrder(lists, listOrder),
        shelves: shelves ?? [],
      };
    });
  },

  async saveTitles(titles: Title[]): Promise<Title[]> {
    await withDb(async (db) => {
      const tx = db.transaction([TITLES_STORE, META_STORE], 'readwrite');
      const done = txComplete(tx);
      writeOrderedStore(tx, TITLES_STORE, META_TITLE_ORDER, titles);
      await done;
    });
    return titles;
  },

  async saveLists(lists: List[]): Promise<List[]> {
    await withDb(async (db) => {
      const tx = db.transaction([LISTS_STORE, META_STORE], 'readwrite');
      const done = txComplete(tx);
      writeOrderedStore(tx, LISTS_STORE, META_LIST_ORDER, lists);
      await done;
    });
    return lists;
  },

  async saveShelves(shelves: string[]): Promise<string[]> {
    await withDb(async (db) => {
      const tx = db.transaction([META_STORE], 'readwrite');
      const metaStore = tx.objectStore(META_STORE);
      metaStore.put(shelves, META_SHELVES);
      metaStore.put(true, META_INITIALIZED);
      await txComplete(tx);
    });
    return shelves;
  },

  async resetToSeed(): Promise<CollectionState> {
    const seed = cloneSeedState();
    await withDb(async (db) => {
      await writeFullCollection(db, seed);
    });
    return seed;
  },

  async clearCollection(): Promise<CollectionState> {
    const empty: CollectionState = { titles: [], lists: [], shelves: [] };
    await withDb(async (db) => {
      await writeFullCollection(db, empty);
    });
    return empty;
  },

  async replaceCollection(state: CollectionState): Promise<CollectionState> {
    const next: CollectionState = {
      titles: structuredClone(state.titles),
      lists: structuredClone(state.lists),
      shelves: [...state.shelves],
    };
    await withDb(async (db) => {
      await writeFullCollection(db, next);
    });
    return next;
  },

  createHolding(input: Omit<Holding, 'id'>): Holding {
    return {
      ...input,
      id: generateId('h'),
      acquiredAt: input.acquiredAt ?? new Date().toISOString().slice(0, 10),
    };
  },

  createList(name: string, color: string, description?: string): List {
    return {
      id: generateId('list'),
      name: name.trim(),
      color,
      description: description?.trim() || undefined,
    };
  },
};
