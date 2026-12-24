import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MUSICBRAINZ_USER_AGENT,
  createMetadataService,
} from './metadata';

function mockJsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('server/metadata', () => {
  describe('getProviderStatuses', () => {
    it('reports configuration status without exposing secret values', () => {
      const service = createMetadataService({
        config: {
          tmdbApiKey: 'super-secret-tmdb-key',
          igdbClientId: undefined,
          igdbAccessToken: undefined,
        },
      });

      const statuses = service.getProviderStatuses();
      expect(statuses).toHaveLength(4);

      const tmdb = statuses.find((s) => s.source === 'TMDB');
      expect(tmdb).toMatchObject({
        configured: true,
        requiresApiKey: true,
      });

      const igdb = statuses.find((s) => s.source === 'IGDB');
      expect(igdb).toMatchObject({
        configured: false,
        requiresApiKey: true,
      });
      expect(igdb?.notice).toContain('IGDB_CLIENT_ID');

      const openLibrary = statuses.find((s) => s.source === 'Open Library');
      expect(openLibrary).toMatchObject({
        configured: true,
        requiresApiKey: false,
      });

      const musicBrainz = statuses.find((s) => s.source === 'MusicBrainz');
      expect(musicBrainz).toMatchObject({
        configured: true,
        requiresApiKey: false,
      });

      expect(JSON.stringify(statuses)).not.toContain('super-secret-tmdb-key');
    });
  });

  describe('TMDB adapter', () => {
    it('maps live movie results and scores confidence', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        mockJsonResponse({
          results: [
            {
              id: 157336,
              title: 'Interstellar',
              release_date: '2014-11-05',
              overview: 'A team of explorers travel through a wormhole.',
              vote_average: 8.43,
            },
            {
              id: 999,
              title: 'Interstellar Wars',
              release_date: '2016-01-01',
              overview: 'Another film.',
              vote_average: 4.1,
            },
          ],
        }),
      );

      const service = createMetadataService({
        config: { tmdbApiKey: 'tmdb-key', tmdbBaseUrl: 'https://tmdb.test/3' },
        fetchImpl,
      });

      const res = await service.search('Interstellar', 'movie');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const calledUrl = String(fetchImpl.mock.calls[0][0]);
      expect(calledUrl).toContain('https://tmdb.test/3/search/movie');
      expect(calledUrl).toContain('api_key=tmdb-key');
      expect(calledUrl).toContain('query=Interstellar');

      expect(res.source).toBe('TMDB');
      expect(res.mode).toBe('live');
      expect(res.notice).toBeUndefined();
      expect(res.candidates).toHaveLength(2);
      expect(res.candidates[0]).toMatchObject({
        externalId: 'tmdb-movie-157336',
        source: 'TMDB',
        mediaType: 'movie',
        title: 'Interstellar',
        year: 2014,
        confidence: 0.99,
        coverMonogram: 'I',
      });
      expect(res.candidates[0].metadata).toMatchObject({
        mediaType: 'movie',
        rating: 8.4,
        synopsis: 'A team of explorers travel through a wormhole.',
      });
      expect(res.candidates[1].confidence).toBeLessThan(res.candidates[0].confidence);
    });

    it('maps live TV show results', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        mockJsonResponse({
          results: [
            {
              id: 60059,
              name: 'Better Call Saul',
              first_air_date: '2015-02-08',
              overview: 'The trials and tribulations of criminal lawyer Jimmy McGill.',
              vote_average: 8.7,
            },
          ],
        }),
      );

      const service = createMetadataService({
        config: { tmdbApiKey: 'tmdb-key' },
        fetchImpl,
      });

      const res = await service.search('Better Call Saul', 'tv');
      expect(res.mode).toBe('live');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'tmdb-tv-60059',
        source: 'TMDB',
        mediaType: 'tv',
        title: 'Better Call Saul',
        year: 2015,
        confidence: 0.99,
      });
      expect(res.candidates[0].metadata).toMatchObject({
        mediaType: 'tv',
        rating: 8.7,
      });
    });

    it('falls back with notice when TMDB_API_KEY is missing', async () => {
      const fetchImpl = vi.fn<typeof fetch>();
      const service = createMetadataService({
        config: { tmdbApiKey: undefined },
        fetchImpl,
      });

      const res = await service.search('Arrival', 'movie');
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(res.source).toBe('TMDB');
      expect(res.mode).toBe('fallback');
      expect(res.notice).toContain('TMDB_API_KEY');
      expect(res.candidates[0].title).toBe('Arrival');
    });
  });

  describe('Open Library adapter', () => {
    it('maps live book results using configurable base URL', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        mockJsonResponse({
          docs: [
            {
              key: '/works/OL45804W',
              title: 'Dune',
              author_name: ['Frank Herbert'],
              first_publish_year: 1965,
              publisher: ['Chilton Books'],
              isbn: ['9780441172719'],
              number_of_pages_median: 412,
              subject: ['Science fiction', 'Desert'],
              ratings_average: 4.56,
            },
          ],
        }),
      );

      const service = createMetadataService({
        config: { openLibraryBaseUrl: 'https://ol.test/' },
        fetchImpl,
      });

      const res = await service.search('Dune', 'book');
      expect(String(fetchImpl.mock.calls[0][0])).toBe(
        'https://ol.test/search.json?q=Dune&limit=8',
      );
      expect(res.source).toBe('Open Library');
      expect(res.mode).toBe('live');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'ol-works-OL45804W',
        source: 'Open Library',
        mediaType: 'book',
        title: 'Dune',
        year: 1965,
        confidence: 0.99,
        subtitle: 'Frank Herbert',
      });
      expect(res.candidates[0].metadata).toMatchObject({
        mediaType: 'book',
        authors: ['Frank Herbert'],
        publisher: 'Chilton Books',
        isbn: '9780441172719',
        pageCount: 412,
        rating: 4.6,
      });
    });
  });

  describe('IGDB adapter', () => {
    it('maps live game results with IGDB headers and Apicalypse body', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        mockJsonResponse([
          {
            id: 119133,
            name: 'Elden Ring',
            first_release_date: 1645747200,
            summary: 'An action RPG set in the Lands Between.',
            rating: 93.4,
            genres: [{ name: 'Role-playing (RPG)' }],
            platforms: [{ name: 'PC' }, { name: 'PS5' }],
            involved_companies: [
              { developer: true, publisher: false, company: { name: 'FromSoftware' } },
              { developer: false, publisher: true, company: { name: 'Bandai Namco' } },
            ],
          },
        ]),
      );

      const service = createMetadataService({
        config: {
          igdbClientId: 'client-123',
          igdbAccessToken: 'token-456',
          igdbBaseUrl: 'https://igdb.test/v4',
        },
        fetchImpl,
      });

      const res = await service.search('Elden Ring', 'game');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const [url, init] = fetchImpl.mock.calls[0];
      expect(String(url)).toBe('https://igdb.test/v4/games');
      expect(init?.method).toBe('POST');
      expect(init?.headers).toMatchObject({
        'Client-ID': 'client-123',
        Authorization: 'Bearer token-456',
      });
      expect(String(init?.body)).toContain('search "Elden Ring"');

      expect(res.source).toBe('IGDB');
      expect(res.mode).toBe('live');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'igdb-119133',
        source: 'IGDB',
        mediaType: 'game',
        title: 'Elden Ring',
        year: 2022,
        confidence: 0.99,
        subtitle: 'FromSoftware',
      });
      expect(res.candidates[0].metadata).toMatchObject({
        mediaType: 'game',
        developer: 'FromSoftware',
        publisher: 'Bandai Namco',
        platforms: ['PC', 'PS5'],
        rating: 9.3,
      });
    });

    it('falls back with notice when IGDB credentials are missing', async () => {
      const fetchImpl = vi.fn<typeof fetch>();
      const service = createMetadataService({
        config: { igdbClientId: 'only-id', igdbAccessToken: undefined },
        fetchImpl,
      });

      const res = await service.search('Hades', 'game');
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(res.source).toBe('IGDB');
      expect(res.mode).toBe('fallback');
      expect(res.notice).toContain('IGDB_CLIENT_ID');
      expect(res.candidates[0].title).toBe('Hades');
    });
  });

  describe('MusicBrainz adapter', () => {
    it('maps live release-group results and sends User-Agent header', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        mockJsonResponse({
          'release-groups': [
            {
              id: 'b1392450-e666-3926-a536-22c65f834433',
              title: 'OK Computer',
              'first-release-date': '1997-05-21',
              'primary-type': 'Album',
              score: 100,
              'artist-credit': [{ name: 'Radiohead' }],
              tags: [{ name: 'alternative rock' }],
            },
          ],
        }),
      );

      const service = createMetadataService({
        config: { musicBrainzBaseUrl: 'https://mb.test' },
        fetchImpl,
      });

      const res = await service.search('OK Computer', 'music');
      const [url, init] = fetchImpl.mock.calls[0];
      expect(String(url)).toBe(
        'https://mb.test/ws/2/release-group?query=OK%20Computer&fmt=json&limit=8',
      );
      expect(init?.headers).toMatchObject({
        'User-Agent': DEFAULT_MUSICBRAINZ_USER_AGENT,
      });

      expect(res.source).toBe('MusicBrainz');
      expect(res.mode).toBe('live');
      expect(res.candidates[0]).toMatchObject({
        externalId: 'mb-b1392450-e666-3926-a536-22c65f834433',
        source: 'MusicBrainz',
        mediaType: 'music',
        title: 'OK Computer',
        year: 1997,
        confidence: 0.99,
        subtitle: 'Radiohead · Album',
      });
      expect(res.candidates[0].metadata).toMatchObject({
        mediaType: 'music',
        artist: 'Radiohead',
        genres: ['alternative rock'],
      });
    });
  });

  describe('fallback handling', () => {
    it('degrades gracefully on upstream HTTP errors and network failures', async () => {
      const httpErrorFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValue(mockJsonResponse({ error: 'boom' }, 503, 'Service Unavailable'));
      const httpService = createMetadataService({ fetchImpl: httpErrorFetch });
      const httpRes = await httpService.search('Circe', 'book');
      expect(httpRes.mode).toBe('fallback');
      expect(httpRes.notice).toContain('HTTP 503');
      expect(httpRes.candidates[0].title).toBe('Circe');

      const offlineFetch = vi
        .fn<typeof fetch>()
        .mockRejectedValue(new Error('network offline'));
      const offlineService = createMetadataService({ fetchImpl: offlineFetch });
      const offlineRes = await offlineService.search('OK Computer', 'music');
      expect(offlineRes.mode).toBe('fallback');
      expect(offlineRes.notice).toContain('network offline');
      expect(offlineRes.candidates[0].source).toBe('MusicBrainz');
    });

    it('returns local sample catalog when query is blank without calling fetch', async () => {
      const fetchImpl = vi.fn<typeof fetch>();
      const service = createMetadataService({ fetchImpl });
      const res = await service.search('   ', 'book');
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(res.mode).toBe('fallback');
      expect(res.candidates.every((c) => c.mediaType === 'book')).toBe(true);
    });

    it('forces offline local catalog when mode is fallback without calling fetch', async () => {
      const fetchImpl = vi.fn<typeof fetch>();
      const service = createMetadataService({
        config: { mode: 'fallback' },
        fetchImpl,
      });
      const res = await service.search('The Shadow of the Wind', 'book');
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(res.mode).toBe('fallback');
      expect(res.notice).toContain('fallback');
      expect(res.candidates[0].title).toBe('The Shadow of the Wind');
    });
  });
});
