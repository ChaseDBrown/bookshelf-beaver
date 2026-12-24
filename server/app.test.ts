import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SHELVES, SEED_LISTS, SEED_TITLES } from '../src/data/seed';
import type { Holding, List, Title } from '../src/domain/types';
import { ImportService, type ImportCandidatePayload } from '../src/services/ImportService';
import { buildApp } from './app';

let app: ReturnType<typeof buildApp>;

beforeEach(() => {
  app = buildApp({ databasePath: ':memory:' });
});

afterEach(async () => {
  await app.close();
});

describe('Fastify + SQLite API', () => {
  it('responds to /api/health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('auto-seeds collection on initialization', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/collection' });
    expect(res.statusCode).toBe(200);

    const body = res.json() as { titles: Title[]; lists: List[]; shelves: string[] };
    expect(body.titles).toEqual(SEED_TITLES);
    expect(body.lists).toEqual(SEED_LISTS);
    expect(body.shelves).toEqual(DEFAULT_SHELVES);
  });

  describe('Titles CRUD', () => {
    it('lists, gets, creates, updates, and deletes a title', async () => {
      const newTitle: Title = {
        id: 'title-interstellar',
        mediaType: 'movie',
        title: 'Interstellar',
        year: 2014,
        coverGradient: 'linear-gradient(155deg, #1b2838 0%, #0d131a 100%)',
        coverAccent: '#8ecae6',
        coverMonogram: 'IS',
        match: { status: 'unmatched' },
        holdings: [
          {
            id: 'h-int-1',
            kind: 'physical',
            platformOrFormat: '4K Blu-ray',
            shelf: 'Office Shelf',
          },
        ],
        listIds: ['shelf-favorites'],
        metadata: {
          mediaType: 'movie',
          director: 'Christopher Nolan',
          cast: ['Matthew McConaughey'],
          runtimeMinutes: 169,
          genres: ['Sci-Fi'],
          synopsis: 'A team of explorers travel through a wormhole in space.',
        },
        addedAt: '2026-12-24T00:00:00Z',
        userRating: 5,
      };

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/titles',
        payload: newTitle,
      });
      expect(createRes.statusCode).toBe(201);
      expect(createRes.json()).toEqual(newTitle);

      const getRes = await app.inject({
        method: 'GET',
        url: `/api/titles/${newTitle.id}`,
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json()).toEqual(newTitle);

      const listRes = await app.inject({ method: 'GET', url: '/api/titles' });
      expect(listRes.statusCode).toBe(200);
      const titles = listRes.json() as Title[];
      expect(titles[0].id).toBe(newTitle.id);

      const updatedTitle: Title = { ...newTitle, year: 2015, userRating: 4 };
      const updateRes = await app.inject({
        method: 'PUT',
        url: `/api/titles/${newTitle.id}`,
        payload: updatedTitle,
      });
      expect(updateRes.statusCode).toBe(200);
      expect(updateRes.json()).toEqual(updatedTitle);

      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/titles/${newTitle.id}`,
      });
      expect(deleteRes.statusCode).toBe(204);

      const missingRes = await app.inject({
        method: 'GET',
        url: `/api/titles/${newTitle.id}`,
      });
      expect(missingRes.statusCode).toBe(404);
    });

    it('bulk replaces titles via PUT /api/titles', async () => {
      const subset = [structuredClone(SEED_TITLES[0])];
      const res = await app.inject({
        method: 'PUT',
        url: '/api/titles',
        payload: subset,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(subset);

      const listRes = await app.inject({ method: 'GET', url: '/api/titles' });
      expect(listRes.json()).toEqual(subset);
    });
  });

  describe('Holdings and TV seasons', () => {
    it('adds, updates, and deletes holdings including shelf and ownedSeasons', async () => {
      const tvTitle = SEED_TITLES.find((t) => t.mediaType === 'tv');
      expect(tvTitle).toBeDefined();

      const newHolding: Holding = {
        id: 'h-tv-new',
        kind: 'physical',
        platformOrFormat: '4K Blu-ray Box Set',
        shelf: 'Media Console',
        ownedSeasons: [1, 2, 3],
        notes: 'Collector edition',
        acquiredAt: '2026-12-20',
      };

      const addRes = await app.inject({
        method: 'POST',
        url: `/api/titles/${tvTitle!.id}/holdings`,
        payload: newHolding,
      });
      expect(addRes.statusCode).toBe(201);
      expect(addRes.json()).toEqual(newHolding);

      const updatedHolding: Holding = {
        ...newHolding,
        shelf: 'Living Room Bookcase',
        ownedSeasons: [1, 2, 3, 4],
      };
      const updateRes = await app.inject({
        method: 'PUT',
        url: `/api/titles/${tvTitle!.id}/holdings/${newHolding.id}`,
        payload: updatedHolding,
      });
      expect(updateRes.statusCode).toBe(200);
      expect(updateRes.json()).toEqual(updatedHolding);

      const getTitleRes = await app.inject({
        method: 'GET',
        url: `/api/titles/${tvTitle!.id}`,
      });
      const persistedHoldings = (getTitleRes.json() as Title).holdings;
      expect(persistedHoldings.find((h) => h.id === newHolding.id)).toEqual(updatedHolding);

      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/titles/${tvTitle!.id}/holdings/${newHolding.id}`,
      });
      expect(deleteRes.statusCode).toBe(204);

      const missingUpdate = await app.inject({
        method: 'PUT',
        url: `/api/titles/${tvTitle!.id}/holdings/${newHolding.id}`,
        payload: updatedHolding,
      });
      expect(missingUpdate.statusCode).toBe(404);
    });
  });

  describe('Lists and Shelves', () => {
    it('creates, replaces, and deletes lists', async () => {
      const newList: List = {
        id: 'list-scifi',
        name: 'Sci-Fi Classics',
        description: 'Best sci-fi picks',
        color: '#336699',
      };

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/lists',
        payload: newList,
      });
      expect(createRes.statusCode).toBe(201);
      expect(createRes.json()).toEqual(newList);

      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/lists/${newList.id}`,
      });
      expect(deleteRes.statusCode).toBe(204);

      const replaced: List[] = [newList];
      const replaceRes = await app.inject({
        method: 'PUT',
        url: '/api/lists',
        payload: replaced,
      });
      expect(replaceRes.statusCode).toBe(200);
      expect(replaceRes.json()).toEqual(replaced);
    });

    it('creates, replaces, and deletes physical shelves including URL-encoded names', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/shelves',
        payload: { name: 'Attic Storage Box' },
      });
      expect(createRes.statusCode).toBe(201);
      expect(createRes.json()).toEqual({ name: 'Attic Storage Box' });

      const listRes = await app.inject({ method: 'GET', url: '/api/shelves' });
      expect(listRes.json()).toContain('Attic Storage Box');

      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/shelves/${encodeURIComponent('Attic Storage Box')}`,
      });
      expect(deleteRes.statusCode).toBe(204);

      const replaced = ['Desk Shelf', 'Top Cabinet', 'Desk Shelf'];
      const replaceRes = await app.inject({
        method: 'PUT',
        url: '/api/shelves',
        payload: replaced,
      });
      expect(replaceRes.statusCode).toBe(200);
      expect(replaceRes.json()).toEqual(['Desk Shelf', 'Top Cabinet']);
    });
  });

  describe('Reset', () => {
    it('restores seed data after mutations', async () => {
      await app.inject({ method: 'PUT', url: '/api/titles', payload: [] });
      await app.inject({ method: 'PUT', url: '/api/lists', payload: [] });
      await app.inject({ method: 'PUT', url: '/api/shelves', payload: [] });

      const resetRes = await app.inject({ method: 'POST', url: '/api/reset' });
      expect(resetRes.statusCode).toBe(200);
      const body = resetRes.json() as { titles: Title[]; lists: List[]; shelves: string[] };
      expect(body.titles).toEqual(SEED_TITLES);
      expect(body.lists).toEqual(SEED_LISTS);
      expect(body.shelves).toEqual(DEFAULT_SHELVES);
    });
  });

  describe('Metadata proxy endpoints', () => {
    it('returns provider status without exposing secrets', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/metadata/providers' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { providers: Array<{ source: string; configured: boolean }> };
      expect(body.providers.map((p) => p.source)).toEqual([
        'TMDB',
        'Open Library',
        'IGDB',
        'MusicBrainz',
      ]);
    });

    it('rejects missing or invalid mediaType on /api/metadata/search', async () => {
      const missing = await app.inject({
        method: 'GET',
        url: '/api/metadata/search?query=Dune',
      });
      expect(missing.statusCode).toBe(400);

      const invalid = await app.inject({
        method: 'GET',
        url: '/api/metadata/search?query=Dune&mediaType=podcast',
      });
      expect(invalid.statusCode).toBe(400);
    });

    it('proxies live results when injected fetch succeeds and falls back when unconfigured', async () => {
      const customApp = buildApp({
        databasePath: ':memory:',
        metadata: {
          config: { tmdbApiKey: undefined },
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                docs: [
                  {
                    key: '/works/OL1W',
                    title: 'Live Book Result',
                    author_name: ['Jane Doe'],
                    first_publish_year: 2023,
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        },
      });
      try {
        const liveRes = await customApp.inject({
          method: 'GET',
          url: '/api/metadata/search?query=Live%20Book&mediaType=book',
        });
        expect(liveRes.statusCode).toBe(200);
        const liveBody = liveRes.json() as {
          source: string;
          mode: string;
          candidates: Array<{ title: string }>;
        };
        expect(liveBody.source).toBe('Open Library');
        expect(liveBody.mode).toBe('live');
        expect(liveBody.candidates[0].title).toBe('Live Book Result');

        const fallbackRes = await customApp.inject({
          method: 'GET',
          url: '/api/metadata/search?query=Arrival&mediaType=movie',
        });
        expect(fallbackRes.statusCode).toBe(200);
        const fallbackBody = fallbackRes.json() as {
          source: string;
          mode: string;
          notice?: string;
          candidates: Array<{ title: string }>;
        };
        expect(fallbackBody.source).toBe('TMDB');
        expect(fallbackBody.mode).toBe('fallback');
        expect(fallbackBody.notice).toContain('TMDB_API_KEY');
        expect(fallbackBody.candidates[0].title).toBe('Arrival');
      } finally {
        await customApp.close();
      }
    });
  });

  describe('Local importer endpoints', () => {
    it('validates path and reads a Calibre fixture via POST /api/import/calibre with Smart Merge', async () => {
      const badReq = await app.inject({
        method: 'POST',
        url: '/api/import/calibre',
        payload: { path: '' },
      });
      expect(badReq.statusCode).toBe(400);

      const dir = mkdtempSync(path.join(tmpdir(), 'api-calibre-'));
      try {
        const db = new DatabaseSync(path.join(dir, 'metadata.db'));
        db.exec(`
          CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT NOT NULL, pubdate TEXT);
          CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
          CREATE TABLE books_authors_link (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, author INTEGER NOT NULL);
          CREATE TABLE data (id INTEGER PRIMARY KEY, book INTEGER NOT NULL, format TEXT NOT NULL);
          INSERT INTO books (id, title, pubdate) VALUES (1, 'Project Hail Mary', '2021-05-04 00:00:00+00:00');
          INSERT INTO authors (id, name) VALUES (1, 'Andy Weir');
          INSERT INTO books_authors_link (id, book, author) VALUES (1, 1, 1);
          INSERT INTO data (id, book, format) VALUES (1, 1, 'EPUB');
        `);
        db.close();

        const res = await app.inject({
          method: 'POST',
          url: '/api/import/calibre',
          payload: { path: dir },
        });
        expect(res.statusCode).toBe(200);
        const body = res.json() as { candidates: ImportCandidatePayload[] };
        expect(body.candidates).toHaveLength(1);
        expect(body.candidates[0].platformOrFormat).toBe('Calibre EPUB');

        const draftRows = ImportService.candidatesToDraftRows(body.candidates, SEED_TITLES);
        expect(draftRows[0].resolution).toBe('attach_holding');
        expect(draftRows[0].existingTitleName).toBe('Project Hail Mary');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('validates path and scans an MP3 folder via POST /api/import/mp3', async () => {
      const badReq = await app.inject({
        method: 'POST',
        url: '/api/import/mp3',
        payload: {},
      });
      expect(badReq.statusCode).toBe(400);

      const missingRes = await app.inject({
        method: 'POST',
        url: '/api/import/mp3',
        payload: { path: '/nonexistent/path/for/mp3/import' },
      });
      expect(missingRes.statusCode).toBe(404);

      const dir = mkdtempSync(path.join(tmpdir(), 'api-mp3-'));
      try {
        writeFileSync(path.join(dir, 'sample.mp3'), Buffer.from('not-real-audio'));
        const res = await app.inject({
          method: 'POST',
          url: '/api/import/mp3',
          payload: { path: dir },
        });
        expect(res.statusCode).toBe(200);
        const body = res.json() as { candidates: ImportCandidatePayload[] };
        expect(body.candidates).toHaveLength(1);
        expect(body.candidates[0].mediaType).toBe('music');
        expect(body.candidates[0].platformOrFormat).toBe('Local MP3');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
