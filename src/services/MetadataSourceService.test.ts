import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOCK_METADATA_CATALOG } from '../data/seed';
import type { MediaType } from '../domain/types';
import { MetadataSourceService } from './MetadataSourceService';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MetadataSourceService', () => {
  describe('getSourceForMediaType', () => {
    it('maps each media type to its metadata source', () => {
      expect(MetadataSourceService.getSourceForMediaType('movie')).toBe('TMDB');
      expect(MetadataSourceService.getSourceForMediaType('tv')).toBe('TMDB');
      expect(MetadataSourceService.getSourceForMediaType('book')).toBe('Open Library');
      expect(MetadataSourceService.getSourceForMediaType('game')).toBe('IGDB');
      expect(MetadataSourceService.getSourceForMediaType('music')).toBe('MusicBrainz');
    });
  });

  describe('search and searchWithStatus', () => {
    it('returns live backend candidates and clears last notice on success', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            source: 'TMDB',
            mode: 'live',
            candidates: [
              {
                ...MOCK_METADATA_CATALOG[0],
                externalId: 'tmdb-movie-157336',
                title: 'Interstellar',
                confidence: 0.99,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await MetadataSourceService.searchWithStatus('Interstellar', 'movie');
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/metadata/search?query=Interstellar&mediaType=movie',
      );
      expect(res.mode).toBe('live');
      expect(res.notice).toBeUndefined();
      expect(res.candidates[0].title).toBe('Interstellar');
      expect(MetadataSourceService.getLastNotice()).toBeUndefined();
    });

    it('surfaces fallback notice returned by the backend proxy', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(
          new Response(
            JSON.stringify({
              source: 'TMDB',
              mode: 'fallback',
              notice: 'TMDB is not configured (missing TMDB_API_KEY). Showing fallback results.',
              candidates: [MOCK_METADATA_CATALOG[0]],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      );

      const res = await MetadataSourceService.searchWithStatus('Arrival', 'movie');
      expect(res.mode).toBe('fallback');
      expect(res.notice).toContain('TMDB_API_KEY');
      expect(MetadataSourceService.getLastNotice()).toBe(res.notice);
    });

    it('falls back locally with a notice when the backend proxy is unreachable', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')),
      );

      const res = await MetadataSourceService.searchWithStatus('Arrival', 'movie');
      expect(res.mode).toBe('fallback');
      expect(res.notice).toContain('offline');
      expect(res.candidates[0].title).toBe('Arrival');
      expect(MetadataSourceService.getLastNotice()).toBe(res.notice);
    });

    it('returns the full catalog when query is empty or whitespace', async () => {
      const results = await MetadataSourceService.search('   ');
      expect(results).toHaveLength(MOCK_METADATA_CATALOG.length);
    });

    it('scopes results to the requested mediaType', async () => {
      const results = await MetadataSourceService.search('', 'game');
      expect(results.length).toBeGreaterThan(0);
      expect(results.every((c) => c.mediaType === 'game')).toBe(true);
    });

    it('scores exact, substring, query-contains-title, subtitle, and token matches in fallback mode', async () => {
      vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')));

      const exact = await MetadataSourceService.search('Arrival', 'movie');
      expect(exact[0].title).toBe('Arrival');
      expect(exact[0].confidence).toBe(0.99);

      const titleContains = await MetadataSourceService.search('Dune', 'movie');
      expect(titleContains[0].title).toBe('Dune: Part Two');
      expect(titleContains[0].confidence).toBe(0.94);

      const queryContainsTitle = await MetadataSourceService.search('Arrival 4K Blu-ray', 'movie');
      expect(queryContainsTitle[0].title).toBe('Arrival');
      expect(queryContainsTitle[0].confidence).toBe(0.9);

      const subtitleMatch = await MetadataSourceService.search('Villeneuve', 'movie');
      expect(subtitleMatch.length).toBeGreaterThanOrEqual(2);
      expect(subtitleMatch.every((c) => c.confidence === 0.82)).toBe(true);

      const tokenMatch = await MetadataSourceService.search('Past Zzzunknown', 'movie');
      expect(tokenMatch[0].title).toBe('Past Lives');
      expect(tokenMatch[0].confidence).toBeCloseTo(0.7, 5);
    });

    it('returns an empty array for unknown queries when no mediaType is specified', async () => {
      const results = await MetadataSourceService.search('Completely Unknown Title XYZ');
      expect(results).toEqual([]);
    });

    it('returns a simulated fallback candidate plus capped catalog suggestions for unknown typed queries', async () => {
      vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')));

      const types: MediaType[] = ['movie', 'tv', 'book', 'game', 'music'];
      for (const mediaType of types) {
        const results = await MetadataSourceService.search('Quantum Beaver Odyssey', mediaType);
        expect(results.length).toBeGreaterThanOrEqual(2);
        expect(results[0].title).toBe('Quantum Beaver Odyssey');
        expect(results[0].mediaType).toBe(mediaType);
        expect(results[0].source).toBe(MetadataSourceService.getSourceForMediaType(mediaType));
        expect(results[0].confidence).toBe(0.91);
        expect(results[0].metadata.mediaType).toBe(mediaType);
        expect(results[0].coverMonogram).toBe('QB');

        for (const extra of results.slice(1)) {
          expect(extra.mediaType).toBe(mediaType);
          expect(extra.confidence).toBeLessThanOrEqual(0.58);
        }
      }
    });
  });

  describe('findBestMatch', () => {
    it('returns the highest-scoring candidate within the mediaType', () => {
      const match = MetadataSourceService.findBestMatch('Elden Ring', 'game');
      expect(match?.title).toBe('Elden Ring');
      expect(match?.source).toBe('IGDB');
      expect(match?.confidence).toBe(0.99);
    });

    it('does not cross mediaType boundaries', () => {
      expect(MetadataSourceService.findBestMatch('Elden Ring', 'movie')).toBeUndefined();
      expect(MetadataSourceService.findBestMatch('Circe', 'book')?.source).toBe('Open Library');
      expect(MetadataSourceService.findBestMatch('Circe', 'tv')).toBeUndefined();
    });

    it('returns undefined when the best score is below the 0.7 threshold', () => {
      expect(MetadataSourceService.findBestMatch('No Such Movie Anywhere', 'movie')).toBeUndefined();
      expect(MetadataSourceService.findBestMatch('Past Foo Bar', 'movie')).toBeUndefined();
    });

    it('returns a match when the score meets the 0.7 threshold', () => {
      const match = MetadataSourceService.findBestMatch('Past Foo', 'movie');
      expect(match?.title).toBe('Past Lives');
      expect(match?.confidence).toBeCloseTo(0.7, 5);
    });
  });
});
