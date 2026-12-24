import { SEED_LISTS, SEED_TITLES } from '../data/seed';
import type { Holding, List, Title } from '../domain/types';

const TITLES_KEY = 'bookshelf-beaver:titles:v2';
const LISTS_KEY = 'bookshelf-beaver:lists:v2';
const SHELVES_KEY = 'bookshelf-beaver:shelves:v2';

// Legacy v1 keys (note: v1 stored Lists under `:shelves:v1` and physical Shelves under `:shelf-locations:v1`).
const LEGACY_TITLES_KEY = 'bookshelf-beaver:titles:v1';
const LEGACY_LISTS_KEY = 'bookshelf-beaver:shelves:v1';
const LEGACY_SHELVES_KEY = 'bookshelf-beaver:shelf-locations:v1';

export const DEFAULT_SHELVES = [
  'Living Room Bookcase',
  'Media Console',
  'Office Shelf',
  'Bedroom Nightstand',
  'Storage Bin A',
];

function safeReadRaw<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in prototype mode
  }
}

interface LegacyHolding extends Omit<Holding, 'shelf'> {
  shelf?: string;
  shelfLocation?: string;
}

interface LegacyTitle extends Omit<Title, 'listIds' | 'holdings'> {
  listIds?: string[];
  shelfIds?: string[];
  holdings?: LegacyHolding[];
}

function migrateHolding(raw: LegacyHolding): { holding: Holding; changed: boolean } {
  const { shelfLocation, shelf, ...rest } = raw;
  const resolvedShelf = shelf !== undefined ? shelf : shelfLocation;
  const changed = 'shelfLocation' in raw;
  return {
    holding: {
      ...rest,
      ...(resolvedShelf ? { shelf: resolvedShelf } : {}),
    },
    changed,
  };
}

function migrateTitle(raw: LegacyTitle): { title: Title; changed: boolean } {
  const { shelfIds, listIds, holdings, ...rest } = raw;
  const resolvedListIds = Array.isArray(listIds)
    ? listIds
    : Array.isArray(shelfIds)
      ? shelfIds
      : [];
  let changed = 'shelfIds' in raw || !Array.isArray(listIds);

  const migratedHoldings = (Array.isArray(holdings) ? holdings : []).map((h) => {
    const res = migrateHolding(h);
    if (res.changed) changed = true;
    return res.holding;
  });

  return {
    title: {
      ...rest,
      listIds: resolvedListIds,
      holdings: migratedHoldings,
    },
    changed,
  };
}

function loadAndMigrateTitles(): Title[] {
  const current = safeReadRaw<unknown>(TITLES_KEY);
  if (Array.isArray(current)) {
    let anyChanged = false;
    const titles = current.map((item) => {
      const res = migrateTitle(item as LegacyTitle);
      if (res.changed) anyChanged = true;
      return res.title;
    });
    if (anyChanged) {
      safeWrite(TITLES_KEY, titles);
    }
    return titles;
  }

  const legacy = safeReadRaw<unknown>(LEGACY_TITLES_KEY);
  if (Array.isArray(legacy)) {
    const titles = legacy.map((item) => migrateTitle(item as LegacyTitle).title);
    safeWrite(TITLES_KEY, titles);
    return titles;
  }

  safeWrite(TITLES_KEY, SEED_TITLES);
  return SEED_TITLES;
}

function loadAndMigrateLists(): List[] {
  const current = safeReadRaw<unknown>(LISTS_KEY);
  if (Array.isArray(current)) {
    return current as List[];
  }

  const legacy = safeReadRaw<unknown>(LEGACY_LISTS_KEY);
  if (Array.isArray(legacy)) {
    const lists = legacy as List[];
    safeWrite(LISTS_KEY, lists);
    return lists;
  }

  safeWrite(LISTS_KEY, SEED_LISTS);
  return SEED_LISTS;
}

function loadAndMigrateShelves(): string[] {
  const current = safeReadRaw<unknown>(SHELVES_KEY);
  if (Array.isArray(current)) {
    return current as string[];
  }

  const legacy = safeReadRaw<unknown>(LEGACY_SHELVES_KEY);
  if (Array.isArray(legacy)) {
    const shelves = legacy as string[];
    safeWrite(SHELVES_KEY, shelves);
    return shelves;
  }

  safeWrite(SHELVES_KEY, DEFAULT_SHELVES);
  return DEFAULT_SHELVES;
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export interface CollectionState {
  titles: Title[];
  lists: List[];
  shelves: string[];
}

/**
 * Async service boundary for collection persistence.
 * Replace this localStorage implementation with HTTP calls to the Node/SQLite backend later.
 */
export const CollectionService = {
  async loadAll(): Promise<CollectionState> {
    const titles = loadAndMigrateTitles();
    const lists = loadAndMigrateLists();
    const shelves = loadAndMigrateShelves();
    return { titles, lists, shelves };
  },

  async saveTitles(titles: Title[]): Promise<Title[]> {
    safeWrite(TITLES_KEY, titles);
    return titles;
  },

  async saveLists(lists: List[]): Promise<List[]> {
    safeWrite(LISTS_KEY, lists);
    return lists;
  },

  async saveShelves(shelves: string[]): Promise<string[]> {
    safeWrite(SHELVES_KEY, shelves);
    return shelves;
  },

  async resetToSeed(): Promise<CollectionState> {
    const titles = structuredClone(SEED_TITLES);
    const lists = structuredClone(SEED_LISTS);
    const shelves = [...DEFAULT_SHELVES];
    safeWrite(TITLES_KEY, titles);
    safeWrite(LISTS_KEY, lists);
    safeWrite(SHELVES_KEY, shelves);
    return { titles, lists, shelves };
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
