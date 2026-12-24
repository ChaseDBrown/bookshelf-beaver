import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_LISTS, SEED_TITLES } from '../data/seed';
import type { List, Title } from '../domain/types';
import { CollectionService, DEFAULT_SHELVES } from './CollectionService';
import { generateId } from './id';
import {
  COLLECTION_DB_NAME,
  COLLECTION_DB_VERSION,
  SAFETY_SNAPSHOTS_STORE,
  openCollectionDb,
} from './idb';
import { createMemoryIndexedDB } from './testIndexedDb';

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

  it('clears all titles, lists, and shelves with clearCollection() without re-seeding on reload', async () => {
    await CollectionService.loadAll();

    const cleared = await CollectionService.clearCollection();
    const reloaded = await CollectionService.loadAll();

    expect(cleared).toEqual({ titles: [], lists: [], shelves: [] });
    expect(reloaded).toEqual({ titles: [], lists: [], shelves: [] });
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
