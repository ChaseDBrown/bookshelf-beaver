import { MOCK_METADATA_CATALOG } from '../data/seed';
import {
  mapComicVineResults,
  mapMusicBrainzResults,
  mapOpenLibraryResults,
  mapTmdbResults,
  searchFallbackCatalog,
  type ComicVineSearchPayload,
  type MetadataSearchResponse,
  type MusicBrainzSearchPayload,
  type OpenLibrarySearchPayload,
  type TmdbSearchPayload,
} from '../domain/metadata';
import type { MediaType, MetadataCandidate, MetadataSourceName } from '../domain/types';
import { MEDIA_TYPE_META } from '../domain/types';
import { SettingsService } from './SettingsService';

const OPEN_LIBRARY_BASE_URL = 'https://openlibrary.org';
const MUSICBRAINZ_BASE_URL = 'https://musicbrainz.org';
const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const COMIC_VINE_BASE_URL = 'https://comicvine.gamespot.com/api';
const REQUEST_TIMEOUT_MS = 6000;

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveOrFallback<TPayload>(
  source: MetadataSourceName,
  url: string,
  query: string,
  mediaType: MediaType,
  mapResults: (payload: TPayload) => MetadataCandidate[],
): Promise<MetadataSearchResponse> {
  try {
    const payload = await fetchJsonWithTimeout<TPayload>(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    return {
      source,
      mode: 'live',
      candidates: mapResults(payload),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'network error';
    return {
      source,
      mode: 'fallback',
      notice: `${source} lookup failed (${reason}). Showing fallback results.`,
      candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, query, mediaType),
    };
  }
}

/**
 * Direct-from-browser Metadata Source adapter (Open Library, MusicBrainz, optional TMDB key,
 * and fallback catalog for IGDB or unconfigured/unreachable providers).
 */
export const MetadataSourceService = {
  getSourceForMediaType(mediaType: MediaType): MetadataSourceName {
    return MEDIA_TYPE_META[mediaType].source;
  },

  async searchWithStatus(
    query: string,
    mediaType?: MediaType,
  ): Promise<MetadataSearchResponse> {
    const clean = query.trim();

    if (!mediaType) {
      return {
        source: 'TMDB',
        mode: 'fallback',
        candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean),
      };
    }

    const source = MEDIA_TYPE_META[mediaType].source;
    if (!clean) {
      return {
        source,
        mode: 'fallback',
        candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
      };
    }

    if (mediaType === 'game') {
      return {
        source,
        mode: 'fallback',
        notice:
          'IGDB requires a server proxy in zero-backend mode. Showing fallback catalog results.',
        candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
      };
    }

    if (mediaType === 'comic') {
      const comicVineKey = SettingsService.getComicVineApiKey();
      if (!comicVineKey) {
        return {
          source,
          mode: 'fallback',
          notice:
            'No Comic Vine API key configured. Add one in Settings for live lookups — showing fallback catalog results.',
          candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
        };
      }

      const url = `${COMIC_VINE_BASE_URL}/search/?api_key=${encodeURIComponent(comicVineKey)}&format=json&resources=volume&query=${encodeURIComponent(clean)}&limit=8`;
      return fetchLiveOrFallback<ComicVineSearchPayload>(source, url, clean, mediaType, (payload) =>
        mapComicVineResults(payload, clean),
      );
    }

    if (mediaType === 'movie' || mediaType === 'tv') {
      const tmdbKey = SettingsService.getTmdbApiKey();
      if (!tmdbKey) {
        return {
          source,
          mode: 'fallback',
          notice:
            'No TMDB API key configured. Add one in Settings for live Movie & TV lookups — showing fallback results.',
          candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
        };
      }

      const endpoint = mediaType === 'movie' ? 'search/movie' : 'search/tv';
      const url = `${TMDB_BASE_URL}/${endpoint}?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(clean)}`;
      return fetchLiveOrFallback<TmdbSearchPayload>(source, url, clean, mediaType, (payload) =>
        mapTmdbResults(payload, clean, mediaType),
      );
    }

    if (mediaType === 'book') {
      const url = `${OPEN_LIBRARY_BASE_URL}/search.json?q=${encodeURIComponent(clean)}&limit=8`;
      return fetchLiveOrFallback<OpenLibrarySearchPayload>(source, url, clean, mediaType, (payload) =>
        mapOpenLibraryResults(payload, clean),
      );
    }

    // music (MusicBrainz)
    const url = `${MUSICBRAINZ_BASE_URL}/ws/2/release-group?query=${encodeURIComponent(clean)}&fmt=json&limit=8`;
    return fetchLiveOrFallback<MusicBrainzSearchPayload>(source, url, clean, mediaType, (payload) =>
      mapMusicBrainzResults(payload, clean),
    );
  },
};
