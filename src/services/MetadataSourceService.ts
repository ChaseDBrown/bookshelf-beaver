import { MOCK_METADATA_CATALOG } from '../data/seed';
import {
  mapMusicBrainzResults,
  mapOpenLibraryResults,
  mapTmdbResults,
  scoreMatch,
  searchFallbackCatalog,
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
const REQUEST_TIMEOUT_MS = 6000;

let lastNotice: string | undefined;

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

/**
 * Direct-from-browser Metadata Source adapter (Open Library, MusicBrainz, optional TMDB key,
 * and fallback catalog for IGDB or unconfigured/unreachable providers).
 */
export const MetadataSourceService = {
  getSourceForMediaType(mediaType: MediaType): MetadataSourceName {
    return MEDIA_TYPE_META[mediaType].source;
  },

  getLastNotice(): string | undefined {
    return lastNotice;
  },

  async searchWithStatus(
    query: string,
    mediaType?: MediaType,
  ): Promise<MetadataSearchResponse> {
    const clean = query.trim();

    if (!mediaType) {
      lastNotice = undefined;
      return {
        source: 'TMDB',
        mode: 'fallback',
        candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean),
      };
    }

    const source = MEDIA_TYPE_META[mediaType].source;
    if (!clean) {
      lastNotice = undefined;
      return {
        source,
        mode: 'fallback',
        candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
      };
    }

    if (mediaType === 'game') {
      const notice =
        'IGDB requires a server proxy in zero-backend mode. Showing fallback catalog results.';
      lastNotice = notice;
      return {
        source,
        mode: 'fallback',
        notice,
        candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
      };
    }

    if (mediaType === 'movie' || mediaType === 'tv') {
      const tmdbKey = SettingsService.getTmdbApiKey();
      if (!tmdbKey) {
        const notice =
          'No TMDB API key configured. Add one in Settings for live Movie & TV lookups — showing fallback results.';
        lastNotice = notice;
        return {
          source,
          mode: 'fallback',
          notice,
          candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
        };
      }

      try {
        const endpoint = mediaType === 'movie' ? 'search/movie' : 'search/tv';
        const url = `${TMDB_BASE_URL}/${endpoint}?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(clean)}`;
        const payload = await fetchJsonWithTimeout<TmdbSearchPayload>(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        lastNotice = undefined;
        return {
          source,
          mode: 'live',
          candidates: mapTmdbResults(payload, clean, mediaType),
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'network error';
        const notice = `${source} lookup failed (${reason}). Showing fallback results.`;
        lastNotice = notice;
        return {
          source,
          mode: 'fallback',
          notice,
          candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
        };
      }
    }

    if (mediaType === 'book') {
      try {
        const url = `${OPEN_LIBRARY_BASE_URL}/search.json?q=${encodeURIComponent(clean)}&limit=8`;
        const payload = await fetchJsonWithTimeout<OpenLibrarySearchPayload>(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        lastNotice = undefined;
        return {
          source,
          mode: 'live',
          candidates: mapOpenLibraryResults(payload, clean),
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'network error';
        const notice = `${source} lookup failed (${reason}). Showing fallback results.`;
        lastNotice = notice;
        return {
          source,
          mode: 'fallback',
          notice,
          candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
        };
      }
    }

    // music (MusicBrainz)
    try {
      const url = `${MUSICBRAINZ_BASE_URL}/ws/2/release-group?query=${encodeURIComponent(clean)}&fmt=json&limit=8`;
      const payload = await fetchJsonWithTimeout<MusicBrainzSearchPayload>(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      lastNotice = undefined;
      return {
        source,
        mode: 'live',
        candidates: mapMusicBrainzResults(payload, clean),
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'network error';
      const notice = `${source} lookup failed (${reason}). Showing fallback results.`;
      lastNotice = notice;
      return {
        source,
        mode: 'fallback',
        notice,
        candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, clean, mediaType),
      };
    }
  },

  async search(query: string, mediaType?: MediaType): Promise<MetadataCandidate[]> {
    const result = await this.searchWithStatus(query, mediaType);
    return result.candidates;
  },

  findBestMatch(title: string, mediaType: MediaType): MetadataCandidate | undefined {
    const q = title.trim().toLowerCase();
    const candidates = MOCK_METADATA_CATALOG.filter((c) => c.mediaType === mediaType);
    let best: { candidate: MetadataCandidate; score: number } | undefined;
    for (const candidate of candidates) {
      const score = scoreMatch(q, candidate);
      if (score >= 0.7 && (!best || score > best.score)) {
        best = { candidate: { ...candidate, confidence: score }, score };
      }
    }
    return best?.candidate;
  },
};
