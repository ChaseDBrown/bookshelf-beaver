import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEED_LISTS, SEED_TITLES } from '../data/seed';
import type { List, Title } from '../domain/types';
import { CollectionService, DEFAULT_SHELVES, generateId } from './CollectionService';

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockFetch(responseBody: unknown, status = 200) {
  const fn = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => responseBody,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('CollectionService', () => {
  describe('HTTP backend calls', () => {
    it('loads the full collection from GET /api/collection', async () => {
      const payload = {
        titles: SEED_TITLES.slice(0, 2),
        lists: SEED_LISTS.slice(0, 1),
        shelves: DEFAULT_SHELVES.slice(0, 2),
      };
      const fetchMock = mockFetch(payload);

      const state = await CollectionService.loadAll();

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/collection',
        expect.objectContaining({ headers: {} }),
      );
      expect(state).toEqual(payload);
    });

    it('saves titles via PUT /api/titles', async () => {
      const customTitles: Title[] = [structuredClone(SEED_TITLES[0])];
      const fetchMock = mockFetch(customTitles);

      const saved = await CollectionService.saveTitles(customTitles);

      expect(fetchMock).toHaveBeenCalledWith('/api/titles', {
        method: 'PUT',
        body: JSON.stringify(customTitles),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(saved).toEqual(customTitles);
    });

    it('saves lists via PUT /api/lists', async () => {
      const customLists: List[] = [{ id: 'list-1', name: 'Favorites', color: '#111111' }];
      const fetchMock = mockFetch(customLists);

      const saved = await CollectionService.saveLists(customLists);

      expect(fetchMock).toHaveBeenCalledWith('/api/lists', {
        method: 'PUT',
        body: JSON.stringify(customLists),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(saved).toEqual(customLists);
    });

    it('saves shelves via PUT /api/shelves', async () => {
      const customShelves = ['Top Shelf', 'Bottom Bin'];
      const fetchMock = mockFetch(customShelves);

      const saved = await CollectionService.saveShelves(customShelves);

      expect(fetchMock).toHaveBeenCalledWith('/api/shelves', {
        method: 'PUT',
        body: JSON.stringify(customShelves),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(saved).toEqual(customShelves);
    });

    it('resets collection via POST /api/reset', async () => {
      const seedPayload = {
        titles: SEED_TITLES,
        lists: SEED_LISTS,
        shelves: DEFAULT_SHELVES,
      };
      const fetchMock = mockFetch(seedPayload);

      const reset = await CollectionService.resetToSeed();

      expect(fetchMock).toHaveBeenCalledWith('/api/reset', {
        method: 'POST',
        headers: {},
      });
      expect(reset).toEqual(seedPayload);
    });

    it('throws a clear error when the API responds with non-OK status', async () => {
      mockFetch({ error: 'Boom' }, 500);

      await expect(CollectionService.loadAll()).rejects.toThrow(
        'API request failed (500) for GET /api/collection',
      );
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
