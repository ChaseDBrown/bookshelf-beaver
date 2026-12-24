import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_LISTS, SEED_TITLES } from '../data/seed';
import type { List, Title } from '../domain/types';
import { CollectionService, DEFAULT_SHELVES, generateId } from './CollectionService';

const TITLES_V2 = 'bookshelf-beaver:titles:v2';
const LISTS_V2 = 'bookshelf-beaver:lists:v2';
const SHELVES_V2 = 'bookshelf-beaver:shelves:v2';

const TITLES_V1 = 'bookshelf-beaver:titles:v1';
const LISTS_V1 = 'bookshelf-beaver:shelves:v1';
const SHELVES_V1 = 'bookshelf-beaver:shelf-locations:v1';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

let storage: Storage;

beforeEach(() => {
  storage = createMemoryStorage();
  vi.stubGlobal('window', { localStorage: storage });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CollectionService', () => {
  describe('loading and saving', () => {
    it('seeds v2 storage when empty', async () => {
      const state = await CollectionService.loadAll();

      expect(state.titles).toEqual(SEED_TITLES);
      expect(state.lists).toEqual(SEED_LISTS);
      expect(state.shelves).toEqual(DEFAULT_SHELVES);

      expect(JSON.parse(storage.getItem(TITLES_V2)!)).toEqual(SEED_TITLES);
      expect(JSON.parse(storage.getItem(LISTS_V2)!)).toEqual(SEED_LISTS);
      expect(JSON.parse(storage.getItem(SHELVES_V2)!)).toEqual(DEFAULT_SHELVES);
    });

    it('persists saved titles, lists, and shelves', async () => {
      const customTitles: Title[] = [structuredClone(SEED_TITLES[0])];
      const customLists: List[] = [{ id: 'list-1', name: 'Favorites', color: '#111111' }];
      const customShelves = ['Top Shelf', 'Bottom Bin'];

      await CollectionService.saveTitles(customTitles);
      await CollectionService.saveLists(customLists);
      await CollectionService.saveShelves(customShelves);

      const loaded = await CollectionService.loadAll();
      expect(loaded.titles).toEqual(customTitles);
      expect(loaded.lists).toEqual(customLists);
      expect(loaded.shelves).toEqual(customShelves);
    });

    it('resets storage to seed data without sharing mutable references', async () => {
      await CollectionService.saveTitles([]);
      await CollectionService.saveLists([]);
      await CollectionService.saveShelves([]);

      const reset = await CollectionService.resetToSeed();
      expect(reset.titles).toEqual(SEED_TITLES);
      expect(reset.lists).toEqual(SEED_LISTS);
      expect(reset.shelves).toEqual(DEFAULT_SHELVES);

      // Mutating returned arrays/objects must not corrupt seed constants
      reset.titles[0].title = 'Mutated';
      reset.lists[0].name = 'Mutated';
      reset.shelves.push('Extra Shelf');

      expect(SEED_TITLES[0].title).not.toBe('Mutated');
      expect(SEED_LISTS[0].name).not.toBe('Mutated');
      expect(DEFAULT_SHELVES).not.toContain('Extra Shelf');
    });

    it('falls back to seed defaults when stored JSON is malformed', async () => {
      storage.setItem(TITLES_V2, '{not valid json');
      storage.setItem(LISTS_V2, 'oops');
      storage.setItem(SHELVES_V2, '');

      const state = await CollectionService.loadAll();
      expect(state.titles).toEqual(SEED_TITLES);
      expect(state.lists).toEqual(SEED_LISTS);
      expect(state.shelves).toEqual(DEFAULT_SHELVES);
    });
  });

  describe('v1 -> v2 migrations', () => {
    it('migrates legacy titles shelfIds -> listIds and shelfLocation -> shelf', async () => {
      const legacyTitle = {
        ...structuredClone(SEED_TITLES[0]),
        listIds: undefined,
        shelfIds: ['shelf-favorites', 'shelf-cozy'],
        holdings: [
          {
            id: 'h-legacy-1',
            kind: 'physical',
            platformOrFormat: '4K Blu-ray',
            shelfLocation: 'Media Console',
          },
          {
            id: 'h-legacy-2',
            kind: 'digital',
            platformOrFormat: 'Apple TV',
            shelfLocation: '',
          },
        ],
      };
      delete (legacyTitle as { listIds?: string[] }).listIds;

      storage.setItem(TITLES_V1, JSON.stringify([legacyTitle]));

      const state = await CollectionService.loadAll();
      expect(state.titles).toHaveLength(1);

      const migrated = state.titles[0];
      expect(migrated.listIds).toEqual(['shelf-favorites', 'shelf-cozy']);
      expect('shelfIds' in migrated).toBe(false);
      expect(migrated.holdings[0].shelf).toBe('Media Console');
      expect('shelfLocation' in migrated.holdings[0]).toBe(false);
      expect(migrated.holdings[1].shelf).toBeUndefined();
      expect('shelfLocation' in migrated.holdings[1]).toBe(false);

      // Persisted under v2 key
      const persisted = JSON.parse(storage.getItem(TITLES_V2)!) as Title[];
      expect(persisted[0].listIds).toEqual(['shelf-favorites', 'shelf-cozy']);
      expect(persisted[0].holdings[0].shelf).toBe('Media Console');
    });

    it('migrates legacy shelves:v1 to lists:v2 and shelf-locations:v1 to shelves:v2', async () => {
      const legacyLists: List[] = [{ id: 'l-1', name: 'Legacy List', color: '#abcdef' }];
      const legacyShelves = ['Attic Box', 'Desk Shelf'];

      storage.setItem(LISTS_V1, JSON.stringify(legacyLists));
      storage.setItem(SHELVES_V1, JSON.stringify(legacyShelves));

      const state = await CollectionService.loadAll();
      expect(state.lists).toEqual(legacyLists);
      expect(state.shelves).toEqual(legacyShelves);
      expect(JSON.parse(storage.getItem(LISTS_V2)!)).toEqual(legacyLists);
      expect(JSON.parse(storage.getItem(SHELVES_V2)!)).toEqual(legacyShelves);
    });

    it('handles partial migration inside v2 titles and prefers new field names over legacy ones', async () => {
      const bothFieldsTitle = {
        ...structuredClone(SEED_TITLES[0]),
        listIds: ['new-list'],
        shelfIds: ['old-list'],
        holdings: [
          {
            id: 'h-both',
            kind: 'physical',
            platformOrFormat: 'Blu-ray',
            shelf: 'New Shelf',
            shelfLocation: 'Old Shelf',
          },
        ],
      };
      const missingListIdsTitle = {
        ...structuredClone(SEED_TITLES[1]),
      };
      delete (missingListIdsTitle as { listIds?: string[] }).listIds;

      storage.setItem(TITLES_V2, JSON.stringify([bothFieldsTitle, missingListIdsTitle]));

      const state = await CollectionService.loadAll();
      expect(state.titles[0].listIds).toEqual(['new-list']);
      expect('shelfIds' in state.titles[0]).toBe(false);
      expect(state.titles[0].holdings[0].shelf).toBe('New Shelf');
      expect('shelfLocation' in state.titles[0].holdings[0]).toBe(false);
      expect(state.titles[1].listIds).toEqual([]);

      // Upgraded v2 payload is written back
      const persisted = JSON.parse(storage.getItem(TITLES_V2)!) as Record<string, unknown>[];
      expect('shelfIds' in persisted[0]).toBe(false);
      expect(persisted[1].listIds).toEqual([]);
    });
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
