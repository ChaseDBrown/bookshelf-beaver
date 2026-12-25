import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_METADATA_CATALOG } from '../data/seed';
import {
  buildSearchQueryVariants,
  evaluateAutoMatch,
  findBestMatch,
  normalizeForMatch,
  normalizeInvertedArticle,
} from '../domain/metadata';
import type { MediaType } from '../domain/types';
import { MetadataSourceService } from './MetadataSourceService';
import { SettingsService } from './SettingsService';
import { createMemoryStorage } from './testStorage';

beforeEach(() => {
  vi.stubGlobal('localStorage', createMemoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MetadataSourceService (direct browser lookups)', () => {
  describe('getSourceForMediaType', () => {
    it('maps each media type to its metadata source', () => {
      expect(MetadataSourceService.getSourceForMediaType('movie')).toBe('TMDB');
      expect(MetadataSourceService.getSourceForMediaType('tv')).toBe('TMDB');
      expect(MetadataSourceService.getSourceForMediaType('book')).toBe('Open Library');
      expect(MetadataSourceService.getSourceForMediaType('comic')).toBe('Comic Vine');
      expect(MetadataSourceService.getSourceForMediaType('game')).toBe('Wikidata');
      expect(MetadataSourceService.getSourceForMediaType('music')).toBe('MusicBrainz');
    });
  });

  describe('direct HTTPS providers', () => {
    it('queries Open Library directly and maps book results', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            docs: [
              {
                key: '/works/OL123W',
                title: 'Piranesi',
                author_name: ['Susanna Clarke'],
                first_publish_year: 2020,
                publisher: ['Bloomsbury'],
                isbn: ['9781635575637'],
                number_of_pages_median: 272,
                subject: ['Fantasy', 'Mystery'],
                ratings_average: 4.3,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Piranesi', 'book');

      expect(fetchMock).toHaveBeenCalledWith(
        'https://openlibrary.org/search.json?q=Piranesi&limit=8',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(res.mode).toBe('live');
      expect(res.source).toBe('Open Library');
      expect(res.notice).toBeUndefined();
      expect(res.candidates[0]).toMatchObject({
        externalId: 'ol-works-OL123W',
        title: 'Piranesi',
        year: 2020,
        subtitle: 'Susanna Clarke',
      });
    });

    it('queries MusicBrainz directly and maps release-group results', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            'release-groups': [
              {
                id: 'rg-123',
                title: 'In Rainbows',
                'first-release-date': '2007-10-10',
                'primary-type': 'Album',
                score: 98,
                'artist-credit': [{ name: 'Radiohead' }],
                tags: [{ name: 'alternative rock' }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('In Rainbows', 'music');

      expect(fetchMock).toHaveBeenCalledWith(
        'https://musicbrainz.org/ws/2/release-group?query=In%20Rainbows&fmt=json&limit=8',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(res.mode).toBe('live');
      expect(res.source).toBe('MusicBrainz');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'mb-rg-123',
        title: 'In Rainbows',
        year: 2007,
        subtitle: 'Radiohead · Album',
      });
    });

    it('queries TMDB directly when a user API key is configured in Settings', async () => {
      SettingsService.saveSettings({ tmdbApiKey: 'user-tmdb-key', comicVineApiKey: '', googleClientId: '' });
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            results: [
              {
                id: 157336,
                title: 'Interstellar',
                release_date: '2014-11-05',
                overview: 'A team travels through a wormhole.',
                vote_average: 8.44,
                poster_path: '/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Interstellar', 'movie');

      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.themoviedb.org/3/search/movie?api_key=user-tmdb-key&query=Interstellar',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(res.mode).toBe('live');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'tmdb-movie-157336',
        title: 'Interstellar',
        year: 2014,
        coverImageUrl: 'https://image.tmdb.org/t/p/w342/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
      });
      expect(res.notice).toBeUndefined();
    });

    it('passes year to TMDB and retries without year when no results match', async () => {
      SettingsService.saveSettings({ tmdbApiKey: 'user-tmdb-key', comicVineApiKey: '', googleClientId: '' });
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ results: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              results: [
                {
                  id: 693134,
                  title: 'Dune: Part Two',
                  release_date: '2024-02-27',
                  poster_path: '/dune2.jpg',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Dune: Part Two', 'movie', {
        year: 2023,
      });

      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        'https://api.themoviedb.org/3/search/movie?api_key=user-tmdb-key&query=Dune%3A%20Part%20Two&year=2023',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        'https://api.themoviedb.org/3/search/movie?api_key=user-tmdb-key&query=Dune%3A%20Part%20Two',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(res.mode).toBe('live');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'tmdb-movie-693134',
        coverImageUrl: 'https://image.tmdb.org/t/p/w342/dune2.jpg',
      });
    });

    it('falls back with a Settings notice when TMDB API key is missing', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Arrival', 'movie');

      expect(fetchMock).not.toHaveBeenCalled();
      expect(res.mode).toBe('fallback');
      expect(res.notice).toMatch(/Settings/i);
      expect(res.candidates[0].title).toBe('Arrival');
    });

    it('queries Wikidata in 3 steps, filters to video games, resolves labels, and maps cover art', async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              search: [
                { id: 'Q64592023', label: 'Elden Ring' },
                { id: 'Q12345', label: 'Elden Ring (Novel)' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              entities: {
                Q64592023: {
                  id: 'Q64592023',
                  labels: { en: { value: 'Elden Ring' } },
                  descriptions: { en: { value: '2022 action role-playing game' } },
                  claims: {
                    P31: [{ mainsnak: { datavalue: { value: { id: 'Q7889' } } } }],
                    P577: [{ mainsnak: { datavalue: { value: { time: '+2022-02-25T00:00:00Z' } } } }],
                    P178: [{ mainsnak: { datavalue: { value: { id: 'Q207807' } } } }],
                    P123: [{ mainsnak: { datavalue: { value: { id: 'Q135370' } } } }],
                    P400: [
                      { mainsnak: { datavalue: { value: { id: 'Q16338' } } } },
                      { mainsnak: { datavalue: { value: { id: 'Q65955599' } } } },
                    ],
                    P136: [{ mainsnak: { datavalue: { value: { id: 'Q1422746' } } } }],
                    P18: [{ mainsnak: { datavalue: { value: 'Elden Ring Boxart.jpg' } } }],
                  },
                },
                Q12345: {
                  id: 'Q12345',
                  labels: { en: { value: 'Elden Ring (Novel)' } },
                  descriptions: { en: { value: 'literary work' } },
                  claims: {
                    P31: [{ mainsnak: { datavalue: { value: { id: 'Q7725634' } } } }],
                  },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              entities: {
                Q207807: { labels: { en: { value: 'FromSoftware' } } },
                Q135370: { labels: { en: { value: 'Bandai Namco Entertainment' } } },
                Q16338: { labels: { en: { value: 'Windows' } } },
                Q65955599: { labels: { en: { value: 'PlayStation 5' } } },
                Q1422746: { labels: { en: { value: 'action role-playing game' } } },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Elden Ring', 'game');

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(String(fetchMock.mock.calls[0][0])).toContain('action=wbsearchentities');
      expect(String(fetchMock.mock.calls[0][0])).toContain('origin=*');
      expect(String(fetchMock.mock.calls[1][0])).toContain('action=wbgetentities');
      expect(String(fetchMock.mock.calls[2][0])).toContain('props=labels');

      expect(res.mode).toBe('live');
      expect(res.source).toBe('Wikidata');
      expect(res.candidates).toHaveLength(1);
      expect(res.candidates[0]).toMatchObject({
        externalId: 'wd-Q64592023',
        source: 'Wikidata',
        mediaType: 'game',
        title: 'Elden Ring',
        year: 2022,
        subtitle: 'FromSoftware · Windows, PlayStation 5',
        coverImageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Elden_Ring_Boxart.jpg?width=400',
        metadata: {
          mediaType: 'game',
          developer: 'FromSoftware',
          publisher: 'Bandai Namco Entertainment',
          platforms: ['Windows', 'PlayStation 5'],
          genres: ['action role-playing game'],
          synopsis: '2022 action role-playing game',
        },
      });
    });

    it('falls back to P154 logo when P18 is missing and soft-matches by year', async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              search: [
                { id: 'Q1', label: 'Doom' },
                { id: 'Q2', label: 'Doom' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              entities: {
                Q1: {
                  id: 'Q1',
                  labels: { en: { value: 'Doom' } },
                  descriptions: { en: { value: '1993 first-person shooter' } },
                  claims: {
                    P31: [{ mainsnak: { datavalue: { value: { id: 'Q7889' } } } }],
                    P577: [{ mainsnak: { datavalue: { value: { time: '+1993-12-10T00:00:00Z' } } } }],
                  },
                },
                Q2: {
                  id: 'Q2',
                  labels: { en: { value: 'Doom' } },
                  descriptions: { en: { value: '2016 video game' } },
                  claims: {
                    P31: [{ mainsnak: { datavalue: { value: { id: 'Q7889' } } } }],
                    P577: [{ mainsnak: { datavalue: { value: { time: '+2016-05-13T00:00:00Z' } } } }],
                    P154: [{ mainsnak: { datavalue: { value: 'Doom logo.svg' } } }],
                  },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Doom', 'game', { year: 2016 });

      expect(res.mode).toBe('live');
      expect(res.candidates).toHaveLength(1);
      expect(res.candidates[0]).toMatchObject({
        externalId: 'wd-Q2',
        year: 2016,
        coverImageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Doom_logo.svg?width=400',
      });
    });

    it('falls back to demo catalog when Wikidata returns an error', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(new Response('Too Many Requests', { status: 429 })),
      );

      const res = await MetadataSourceService.searchWithStatus('Elden Ring', 'game');

      expect(res.mode).toBe('fallback');
      expect(res.source).toBe('Wikidata');
      expect(res.errorStatus).toBe(429);
      expect(res.notice).toContain('429');
      expect(res.candidates[0].title).toBe('Elden Ring');
    });

    it('falls back with a Settings notice for Comic Vine without calling fetch when key is missing', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Saga', 'comic');

      expect(fetchMock).not.toHaveBeenCalled();
      expect(res.mode).toBe('fallback');
      expect(res.source).toBe('Comic Vine');
      expect(res.notice).toMatch(/Settings/i);
      expect(res.candidates[0].title).toBe('Saga');
    });

    it('queries Comic Vine directly when a user API key is configured in Settings', async () => {
      SettingsService.saveSettings({
        tmdbApiKey: '',
        comicVineApiKey: 'user-cv-key',
        googleClientId: '',
      });
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            results: [
              {
                id: 99999,
                name: 'Invincible',
                start_year: '2003',
                count_of_issues: 144,
                publisher: { name: 'Image Comics' },
                deck: 'Mark Grayson inherits superpowers.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Invincible', 'comic');

      expect(fetchMock).toHaveBeenCalledWith(
        'https://comicvine.gamespot.com/api/search/?api_key=user-cv-key&format=json&resources=volume&query=Invincible&limit=8',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(res.mode).toBe('live');
      expect(res.source).toBe('Comic Vine');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'cv-99999',
        title: 'Invincible',
        year: 2003,
        subtitle: 'Image Comics · 144 issues',
      });
    });

    it('falls back locally with a notice on network errors or rate limits', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(new Response('Too Many Requests', { status: 429 })),
      );

      const res = await MetadataSourceService.searchWithStatus('Circe', 'book');
      expect(res.mode).toBe('fallback');
      expect(res.notice).toContain('429');
      expect(res.candidates[0].title).toBe('Circe');
    });
  });

  describe('fallback catalog and matching', () => {
    it('returns the full catalog when query is empty or whitespace', async () => {
      const res = await MetadataSourceService.searchWithStatus('   ');
      expect(res.mode).toBe('fallback');
      expect(res.notice).toBeUndefined();
      expect(res.candidates).toHaveLength(MOCK_METADATA_CATALOG.length);
    });

    it('scopes results to the requested mediaType', async () => {
      const res = await MetadataSourceService.searchWithStatus('', 'game');
      expect(res.mode).toBe('fallback');
      expect(res.notice).toBeUndefined();
      expect(res.candidates.length).toBeGreaterThan(0);
      expect(res.candidates.every((c) => c.mediaType === 'game')).toBe(true);
    });

    it('returns a simulated fallback candidate plus capped catalog suggestions for unknown typed queries', async () => {
      vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')));

      const types: MediaType[] = ['movie', 'tv', 'book', 'comic', 'game', 'music'];
      for (const mediaType of types) {
        const res = await MetadataSourceService.searchWithStatus('Quantum Beaver Odyssey', mediaType);
        expect(res.mode).toBe('fallback');
        expect(res.candidates.length).toBeGreaterThanOrEqual(2);
        expect(res.candidates[0].title).toBe('Quantum Beaver Odyssey');
        expect(res.candidates[0].mediaType).toBe(mediaType);
        expect(res.candidates[0].confidence).toBe(0.91);
        for (const extra of res.candidates.slice(1)) {
          expect(extra.confidence).toBeLessThanOrEqual(0.58);
        }
      }
    });

    it('findBestMatch respects mediaType and 0.7 threshold', () => {
      expect(findBestMatch(MOCK_METADATA_CATALOG, 'Elden Ring', 'game')?.confidence).toBe(0.99);
      expect(findBestMatch(MOCK_METADATA_CATALOG, 'Elden Ring', 'movie')).toBeUndefined();
      expect(findBestMatch(MOCK_METADATA_CATALOG, 'No Such Movie Anywhere', 'movie')).toBeUndefined();
    });

    it('evaluateAutoMatch normalizes leading articles and punctuation for exact matches', () => {
      expect(normalizeForMatch('The Matrix: Reloaded!')).toBe('matrix reloaded');
      const result = evaluateAutoMatch(
        'Arrival',
        [
          {
            ...MOCK_METADATA_CATALOG.find((c) => c.mediaType === 'movie')!,
            title: 'The Arrival!',
            year: 2016,
            confidence: 0.99,
          },
        ],
        { year: 2016 },
      );
      expect(result.reviewReasons).toEqual([]);
    });

    it('normalizeInvertedArticle moves trailing English articles to the front and preserves casing', () => {
      expect(normalizeInvertedArticle('Matrix, The')).toBe('The Matrix');
      expect(normalizeInvertedArticle('matrix, the')).toBe('the matrix');
      expect(normalizeInvertedArticle('Lord of the Rings, The: The Two Towers')).toBe(
        'The Lord of the Rings: The Two Towers',
      );
      expect(normalizeInvertedArticle('Thing, The (1982)')).toBe('The Thing (1982)');
      expect(normalizeInvertedArticle('Matrix, The - Special Edition')).toBe(
        'The Matrix - Special Edition',
      );
      expect(normalizeInvertedArticle('Good, the Bad and the Ugly, The')).toBe(
        'The Good, the Bad and the Ugly',
      );
      expect(normalizeInvertedArticle('Day in the Life, A')).toBe('A Day in the Life');
      expect(normalizeInvertedArticle('American Werewolf, An')).toBe('An American Werewolf');
      expect(normalizeInvertedArticle('Planes, Trains and Automobiles')).toBe(
        'Planes, Trains and Automobiles',
      );
      expect(normalizeInvertedArticle('Foo, The: Bar, A')).toBe('The Foo: Bar, A');
      expect(normalizeInvertedArticle('Foo, A Bar')).toBe('Foo, A Bar');
    });

    it('normalizeForMatch equates "&"/"and", spaced dashes/colons, and inverted articles', () => {
      expect(normalizeForMatch('Matrix, The')).toBe('matrix');
      expect(normalizeForMatch('The Matrix')).toBe('matrix');
      expect(normalizeForMatch('Fast & Furious')).toBe(normalizeForMatch('Fast and Furious'));
      expect(normalizeForMatch('Star Wars - A New Hope')).toBe(
        normalizeForMatch('Star Wars: A New Hope'),
      );
      expect(normalizeForMatch('Star Wars – A New Hope')).toBe(
        normalizeForMatch('Star Wars: A New Hope'),
      );
      expect(normalizeForMatch('Spider-Man')).toBe('spider man');
    });

    it('buildSearchQueryVariants normalizes inverted articles and caps alternates at 2', () => {
      expect(buildSearchQueryVariants('Matrix, The')).toEqual(['The Matrix']);
      expect(buildSearchQueryVariants('Fast & Furious')).toEqual([
        'Fast & Furious',
        'Fast and Furious',
      ]);
      expect(buildSearchQueryVariants('Fast and Furious')).toEqual([
        'Fast and Furious',
        'Fast & Furious',
      ]);
      expect(buildSearchQueryVariants('Star Wars - A New Hope')).toEqual([
        'Star Wars - A New Hope',
        'Star Wars: A New Hope',
      ]);
      expect(buildSearchQueryVariants('Spider-Man')).toEqual(['Spider-Man']);
      expect(buildSearchQueryVariants('Good & Evil - The Beginning')).toEqual([
        'Good & Evil - The Beginning',
        'Good and Evil - The Beginning',
        'Good & Evil: The Beginning',
      ]);
    });

    it('searchWithStatus rewrites inverted articles and retries "&"/"and" and spaced-dash variants when needed', async () => {
      SettingsService.saveSettings({ tmdbApiKey: 'test-tmdb-key', comicVineApiKey: '', googleClientId: '' });
      const requestedQueries: string[] = [];
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
        const url = new URL(String(input));
        const q = url.searchParams.get('query') ?? '';
        requestedQueries.push(q);

        if (q === 'The Matrix') {
          return new Response(
            JSON.stringify({
              results: [{ id: 603, title: 'The Matrix', release_date: '1999-03-31', vote_average: 8.2 }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (q === 'Fast and Furious') {
          return new Response(
            JSON.stringify({
              results: [
                { id: 1, title: 'Fast & Furious', release_date: '2009-04-02', vote_average: 6.7 },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (q === 'Star Wars: A New Hope') {
          return new Response(
            JSON.stringify({
              results: [
                { id: 11, title: 'Star Wars: A New Hope', release_date: '1977-05-25', vote_average: 8.2 },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      const matrixRes = await MetadataSourceService.searchWithStatus('Matrix, The', 'movie');
      expect(matrixRes.candidates[0]?.title).toBe('The Matrix');
      expect(requestedQueries).toEqual(['The Matrix']);

      requestedQueries.length = 0;
      const fastRes = await MetadataSourceService.searchWithStatus('Fast & Furious', 'movie');
      expect(fastRes.candidates[0]?.title).toBe('Fast & Furious');
      expect(requestedQueries).toEqual(['Fast & Furious', 'Fast and Furious']);

      requestedQueries.length = 0;
      const swRes = await MetadataSourceService.searchWithStatus('Star Wars - A New Hope', 'movie');
      expect(swRes.candidates[0]?.title).toBe('Star Wars: A New Hope');
      expect(requestedQueries).toEqual(['Star Wars - A New Hope', 'Star Wars: A New Hope']);
    });

    it('evaluateAutoMatch flags year mismatch (> 1 year), substring matches, and unresolved close ties', () => {
      const base = MOCK_METADATA_CATALOG.find((c) => c.mediaType === 'movie')!;
      const dune1984 = { ...base, externalId: 'd1', title: 'Dune', year: 1984, confidence: 0.99 };
      const dune2021 = { ...base, externalId: 'd2', title: 'Dune', year: 2021, confidence: 0.99 };

      // Year breaks the tie cleanly
      const resolved = evaluateAutoMatch('Dune', [dune1984, dune2021], { year: 2021 });
      expect(resolved.candidate?.externalId).toBe('d2');
      expect(resolved.reviewReasons).toEqual([]);

      // Missing year leaves tie unresolved
      const tied = evaluateAutoMatch('Dune', [dune1984, dune2021]);
      expect(tied.reviewReasons).toContain('ambiguous_match');

      // Year mismatch > 1 year flags year_mismatch
      const mismatched = evaluateAutoMatch('Dune', [dune2021], { year: 1984 });
      expect(mismatched.reviewReasons).toContain('year_mismatch');

      // True substring flags substring_match
      const sub = evaluateAutoMatch(
        'Dune',
        [{ ...dune2021, title: 'Dune: Part Two', confidence: 0.94 }],
        { year: 2021 },
      );
      expect(sub.reviewReasons).toContain('substring_match');
    });
  });

  describe('when demo mode is off', () => {
    beforeEach(() => {
      SettingsService.setDemoMode(false);
    });

    it('returns no candidates and a notice for unconfigured TMDB and Comic Vine', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const movieRes = await MetadataSourceService.searchWithStatus('Arrival', 'movie');
      expect(movieRes.candidates).toEqual([]);
      expect(movieRes.notice).toMatch(/TMDB API key/i);
      expect(movieRes.notice).toMatch(/Demo mode is off/i);

      const comicRes = await MetadataSourceService.searchWithStatus('Saga', 'comic');
      expect(comicRes.candidates).toEqual([]);
      expect(comicRes.notice).toMatch(/Comic Vine API key/i);
      expect(comicRes.notice).toMatch(/Demo mode is off/i);

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns no candidates and a notice when a Wikidata lookup fails', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(new Response('Service Unavailable', { status: 503 })),
      );

      const res = await MetadataSourceService.searchWithStatus('Elden Ring', 'game');
      expect(res.candidates).toEqual([]);
      expect(res.source).toBe('Wikidata');
      expect(res.errorStatus).toBe(503);
      expect(res.notice).toContain('503');
      expect(res.notice).toMatch(/Demo mode is off/i);
    });

    it('returns no candidates and a notice when a live lookup fails', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(new Response('Server Error', { status: 500 })),
      );

      const res = await MetadataSourceService.searchWithStatus('Circe', 'book');
      expect(res.candidates).toEqual([]);
      expect(res.errorStatus).toBe(500);
      expect(res.notice).toContain('500');
      expect(res.notice).toMatch(/Demo mode is off/i);
    });

    it('returns no fallback candidates for empty queries or omitted mediaType', async () => {
      const noTypeRes = await MetadataSourceService.searchWithStatus('Arrival');
      expect(noTypeRes.candidates).toEqual([]);
      expect(noTypeRes.notice).toMatch(/Demo mode is off/i);

      const emptyRes = await MetadataSourceService.searchWithStatus('   ', 'game');
      expect(emptyRes.candidates).toEqual([]);
      expect(emptyRes.notice).toMatch(/Demo mode is off/i);
    });

    it('still performs live lookups when the provider is supported or configured', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            docs: [{ key: '/works/OL1W', title: 'Piranesi', author_name: ['Susanna Clarke'] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Piranesi', 'book');
      expect(res.mode).toBe('live');
      expect(res.candidates).toHaveLength(1);
      expect(res.candidates[0].title).toBe('Piranesi');
    });
  });

  describe('enrichCandidate (TMDB detail lookups)', () => {
    it('enriches a live TMDB movie candidate with directors, top 8 cast, runtime, and genres', async () => {
      SettingsService.saveSettings({ tmdbApiKey: 'user-tmdb-key', comicVineApiKey: '', googleClientId: '' });
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            runtime: 128,
            genres: [{ id: 16, name: 'Animation' }, { id: 28, name: 'Action' }],
            overview: 'Detailed movie synopsis.',
            vote_average: 8.6,
            credits: {
              crew: [
                { name: 'Phil Lord', job: 'Producer' },
                { name: 'Bob Persichetti', job: 'Director' },
                { name: 'Peter Ramsey', job: 'Director' },
                { name: 'Rodney Rothman', job: 'Director' },
              ],
              cast: Array.from({ length: 10 }, (_, i) => ({ name: `Actor ${i + 1}` })),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const baseCandidate = {
        externalId: 'tmdb-movie-324857',
        source: 'TMDB' as const,
        mediaType: 'movie' as const,
        title: 'Spider-Verse',
        year: 2018,
        confidence: 0.95,
        subtitle: 'TMDB Movie · 2018',
        coverGradient: 'grad',
        coverAccent: '#fff',
        coverMonogram: 'SV',
        metadata: {
          mediaType: 'movie' as const,
          director: 'Unknown',
          cast: [],
          genres: [],
          synopsis: '',
        },
      };

      const { candidate, enriched } = await MetadataSourceService.enrichCandidate(baseCandidate);

      expect(enriched).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.themoviedb.org/3/movie/324857?api_key=user-tmdb-key&append_to_response=credits',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(candidate.metadata).toEqual({
        mediaType: 'movie',
        director: 'Bob Persichetti, Peter Ramsey, Rodney Rothman',
        cast: ['Actor 1', 'Actor 2', 'Actor 3', 'Actor 4', 'Actor 5', 'Actor 6', 'Actor 7', 'Actor 8'],
        runtimeMinutes: 128,
        genres: ['Animation', 'Action'],
        rating: 8.6,
        synopsis: 'Detailed movie synopsis.',
      });
    });

    it('enriches a live TMDB TV candidate with creator, cast, totalSeasons, genres, and mapped status', async () => {
      SettingsService.saveSettings({ tmdbApiKey: 'user-tmdb-key', comicVineApiKey: '', googleClientId: '' });
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              number_of_seasons: 5,
              status: 'Canceled',
              type: 'Scripted',
              created_by: [{ name: 'Creator One' }, { name: 'Creator Two' }],
              genres: [{ id: 18, name: 'Drama' }],
              credits: {
                cast: [{ name: 'Lead A' }, { name: 'Lead B' }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              number_of_seasons: 1,
              status: 'Ended',
              type: 'Miniseries',
              created_by: [{ name: 'Mini Creator' }],
              credits: { cast: [] },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      const baseTv = {
        externalId: 'tmdb-tv-12345',
        source: 'TMDB' as const,
        mediaType: 'tv' as const,
        title: 'Example Show',
        year: 2020,
        confidence: 0.92,
        subtitle: 'TMDB TV Series · 2020',
        coverGradient: 'grad',
        coverAccent: '#fff',
        coverMonogram: 'ES',
        metadata: {
          mediaType: 'tv' as const,
          creator: 'Unknown',
          cast: [],
          totalSeasons: 1,
          status: 'Unknown' as const,
          genres: [],
          synopsis: 'Existing synopsis',
        },
      };

      const canceled = await MetadataSourceService.enrichCandidate(baseTv);
      expect(canceled.enriched).toBe(true);
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        'https://api.themoviedb.org/3/tv/12345?api_key=user-tmdb-key&append_to_response=credits',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(canceled.candidate.metadata).toMatchObject({
        mediaType: 'tv',
        creator: 'Creator One, Creator Two',
        cast: ['Lead A', 'Lead B'],
        totalSeasons: 5,
        status: 'Ended',
        genres: ['Drama'],
        synopsis: 'Existing synopsis',
      });

      const miniseries = await MetadataSourceService.enrichCandidate(baseTv);
      expect(miniseries.enriched).toBe(true);
      expect(miniseries.candidate.metadata).toMatchObject({
        creator: 'Mini Creator',
        totalSeasons: 1,
        status: 'Limited Series',
      });
    });

    it('falls back to the original candidate with enriched=false when detail fetch fails', async () => {
      SettingsService.saveSettings({ tmdbApiKey: 'user-tmdb-key', comicVineApiKey: '', googleClientId: '' });
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(new Response('Server Error', { status: 500 })),
      );

      const baseCandidate = {
        externalId: 'tmdb-movie-99',
        source: 'TMDB' as const,
        mediaType: 'movie' as const,
        title: 'Fallback Film',
        confidence: 0.9,
        subtitle: 'TMDB Movie',
        coverGradient: 'grad',
        coverAccent: '#fff',
        coverMonogram: 'FF',
        metadata: {
          mediaType: 'movie' as const,
          director: 'Unknown',
          cast: [],
          genres: [],
          synopsis: 'Basic summary',
        },
      };

      const result = await MetadataSourceService.enrichCandidate(baseCandidate);
      expect(result.enriched).toBe(false);
      expect(result.candidate).toBe(baseCandidate);
    });

    it('no-ops without calling fetch for non-TMDB or simulated TMDB candidates', async () => {
      SettingsService.saveSettings({ tmdbApiKey: 'user-tmdb-key', comicVineApiKey: '', googleClientId: '' });
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal('fetch', fetchMock);

      const simulated = {
        externalId: 'tmdb-sim-1',
        source: 'TMDB' as const,
        mediaType: 'movie' as const,
        title: 'Sim Film',
        confidence: 0.9,
        subtitle: 'Simulated TMDB match',
        coverGradient: 'grad',
        coverAccent: '#fff',
        coverMonogram: 'SF',
        metadata: {
          mediaType: 'movie' as const,
          director: 'Sample Director',
          cast: ['Lead'],
          genres: ['Drama'],
          synopsis: 'Simulated',
        },
      };

      const nonTmdb = {
        ...simulated,
        externalId: 'ol-works-OL1W',
        source: 'Open Library' as const,
        mediaType: 'book' as const,
        metadata: {
          mediaType: 'book' as const,
          authors: ['Author'],
          publisher: 'Press',
          genres: [],
          synopsis: '',
        },
      };

      expect(await MetadataSourceService.enrichCandidate(simulated)).toEqual({
        candidate: simulated,
        enriched: true,
      });
      expect(await MetadataSourceService.enrichCandidate(nonTmdb)).toEqual({
        candidate: nonTmdb,
        enriched: true,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
