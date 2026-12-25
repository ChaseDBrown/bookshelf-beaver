import { MOCK_METADATA_CATALOG } from '../data/seed';
import {
  AUTO_MATCH_REVIEW_THRESHOLD,
  applyTmdbDetails,
  buildSearchQueryVariants,
  collectWikidataLabelIds,
  extractWikidataLabelMap,
  isWikidataVideoGameEntity,
  mapComicVineResults,
  mapMusicBrainzResults,
  mapOpenLibraryResults,
  mapTmdbResults,
  mapWikidataGameResults,
  parseTmdbExternalId,
  scoreMatch,
  searchFallbackCatalog,
  type ComicVineSearchPayload,
  type MetadataSearchResponse,
  type MusicBrainzSearchPayload,
  type OpenLibrarySearchPayload,
  type TmdbMovieDetailPayload,
  type TmdbSearchPayload,
  type TmdbTvDetailPayload,
  type WikidataEntitiesPayload,
  type WikidataEntity,
  type WikidataSearchPayload,
} from '../domain/metadata';
import type { MediaType, MetadataCandidate, MetadataSourceName } from '../domain/types';
import { MEDIA_TYPE_META } from '../domain/types';
import { SettingsService } from './SettingsService';

const OPEN_LIBRARY_BASE_URL = 'https://openlibrary.org';
const MUSICBRAINZ_BASE_URL = 'https://musicbrainz.org';
const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const COMIC_VINE_BASE_URL = 'https://comicvine.gamespot.com/api';
const WIKIDATA_API_URL = 'https://www.wikidata.org/w/api.php';
const REQUEST_TIMEOUT_MS = 6000;

class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new HttpStatusError(res.status);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const DISABLED_FALLBACK_NOTICE =
  'Demo mode is off, so no fallback results were returned.';

function fallbackResponse(
  source: MetadataSourceName,
  query: string,
  mediaType: MediaType | undefined,
  enabledNotice?: string,
  disabledReason?: string,
  errorStatus?: number,
): MetadataSearchResponse {
  if (!SettingsService.isDemoMode()) {
    return {
      source,
      mode: 'fallback',
      notice: disabledReason
        ? `${disabledReason} ${DISABLED_FALLBACK_NOTICE}`
        : DISABLED_FALLBACK_NOTICE,
      candidates: [],
      ...(errorStatus !== undefined ? { errorStatus } : {}),
    };
  }
  return {
    source,
    mode: 'fallback',
    notice: enabledNotice,
    candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, query, mediaType),
    ...(errorStatus !== undefined ? { errorStatus } : {}),
  };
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
    const errorStatus = err instanceof HttpStatusError ? err.status : undefined;
    return fallbackResponse(
      source,
      query,
      mediaType,
      `${source} lookup failed (${reason}). Showing fallback results.`,
      `${source} lookup failed (${reason}).`,
      errorStatus,
    );
  }
}

export interface MetadataSearchOptions {
  year?: number;
}

function getTopCandidateScore(query: string, candidates: MetadataCandidate[]): number {
  if (candidates.length === 0) return -1;
  return candidates.reduce((best, candidate) => Math.max(best, scoreMatch(query, candidate)), 0);
}

async function executeSearchOnce(
  clean: string,
  mediaType: MediaType,
  options?: MetadataSearchOptions,
): Promise<MetadataSearchResponse> {
  const source = MEDIA_TYPE_META[mediaType].source;

  if (mediaType === 'game') {
    try {
      const searchUrl = `${WIKIDATA_API_URL}?action=wbsearchentities&format=json&origin=*&language=en&type=item&limit=12&search=${encodeURIComponent(clean)}`;
      const searchPayload = await fetchJsonWithTimeout<WikidataSearchPayload>(searchUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const candidateIds = (searchPayload.search ?? [])
        .map((item) => item.id?.trim())
        .filter((id): id is string => Boolean(id));

      if (candidateIds.length === 0) {
        return {
          source,
          mode: 'live',
          candidates: [],
        };
      }

      const entitiesUrl = `${WIKIDATA_API_URL}?action=wbgetentities&format=json&origin=*&props=labels|descriptions|claims&languages=en&ids=${encodeURIComponent(candidateIds.join('|'))}`;
      const entitiesPayload = await fetchJsonWithTimeout<WikidataEntitiesPayload>(entitiesUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });

      const gameEntities: WikidataEntity[] = candidateIds
        .map((id) => entitiesPayload.entities?.[id])
        .filter((entity): entity is WikidataEntity => Boolean(entity && isWikidataVideoGameEntity(entity)));

      if (gameEntities.length === 0) {
        return {
          source,
          mode: 'live',
          candidates: [],
        };
      }

      const labelIds = collectWikidataLabelIds(gameEntities);
      let labelMap: Record<string, string> = {};
      if (labelIds.length > 0) {
        const labelsUrl = `${WIKIDATA_API_URL}?action=wbgetentities&format=json&origin=*&props=labels&languages=en&ids=${encodeURIComponent(labelIds.join('|'))}`;
        const labelsPayload = await fetchJsonWithTimeout<WikidataEntitiesPayload>(labelsUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        labelMap = extractWikidataLabelMap(labelsPayload);
      }

      return {
        source,
        mode: 'live',
        candidates: mapWikidataGameResults(gameEntities, labelMap, clean, options?.year),
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'network error';
      const errorStatus = err instanceof HttpStatusError ? err.status : undefined;
      return fallbackResponse(
        source,
        clean,
        mediaType,
        `${source} lookup failed (${reason}). Showing fallback results.`,
        `${source} lookup failed (${reason}).`,
        errorStatus,
      );
    }
  }

  if (mediaType === 'comic') {
    const comicVineKey = SettingsService.getComicVineApiKey();
    if (!comicVineKey) {
      return fallbackResponse(
        source,
        clean,
        mediaType,
        'No Comic Vine API key configured. Add one in Settings for live lookups — showing fallback catalog results.',
        'No Comic Vine API key configured. Add one in Settings for live lookups.',
      );
    }

    const url = `${COMIC_VINE_BASE_URL}/search/?api_key=${encodeURIComponent(comicVineKey)}&format=json&resources=volume&query=${encodeURIComponent(clean)}&limit=8`;
    return fetchLiveOrFallback<ComicVineSearchPayload>(source, url, clean, mediaType, (payload) =>
      mapComicVineResults(payload, clean),
    );
  }

  if (mediaType === 'movie' || mediaType === 'tv') {
    const tmdbKey = SettingsService.getTmdbApiKey();
    if (!tmdbKey) {
      return fallbackResponse(
        source,
        clean,
        mediaType,
        'No TMDB API key configured. Add one in Settings for live Movie & TV lookups — showing fallback results.',
        'No TMDB API key configured. Add one in Settings for live Movie & TV lookups.',
      );
    }

    const endpoint = mediaType === 'movie' ? 'search/movie' : 'search/tv';
    const baseUrl = `${TMDB_BASE_URL}/${endpoint}?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(clean)}`;
    const year = options?.year;
    if (year !== undefined && Number.isFinite(year)) {
      const yearParam = mediaType === 'movie' ? 'year' : 'first_air_date_year';
      const yearUrl = `${baseUrl}&${yearParam}=${encodeURIComponent(String(Math.trunc(year)))}`;
      const yearResponse = await fetchLiveOrFallback<TmdbSearchPayload>(
        source,
        yearUrl,
        clean,
        mediaType,
        (payload) => mapTmdbResults(payload, clean, mediaType),
      );
      if (yearResponse.mode !== 'live' || yearResponse.candidates.length > 0) {
        return yearResponse;
      }
    }

    return fetchLiveOrFallback<TmdbSearchPayload>(source, baseUrl, clean, mediaType, (payload) =>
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
}

/**
 * Direct-from-browser Metadata Source adapter (Open Library, MusicBrainz, Wikidata,
 * optional TMDB/Comic Vine keys, and demo-mode fallback catalog when unconfigured/unreachable).
 */
export const MetadataSourceService = {
  getSourceForMediaType(mediaType: MediaType): MetadataSourceName {
    return MEDIA_TYPE_META[mediaType].source;
  },

  async searchWithStatus(
    query: string,
    mediaType?: MediaType,
    options?: MetadataSearchOptions,
  ): Promise<MetadataSearchResponse> {
    const variants = buildSearchQueryVariants(query);

    if (!mediaType) {
      return fallbackResponse('TMDB', variants[0] ?? '', undefined);
    }

    const source = MEDIA_TYPE_META[mediaType].source;
    if (variants.length === 0) {
      return fallbackResponse(source, '', mediaType);
    }

    let bestResponse: MetadataSearchResponse | undefined;
    let bestScore = -1;

    for (const variant of variants) {
      const response = await executeSearchOnce(variant, mediaType, options);
      const topScore = getTopCandidateScore(variant, response.candidates);

      if (bestResponse === undefined || topScore > bestScore) {
        bestResponse = response;
        bestScore = topScore;
      }

      if (
        response.mode !== 'live' ||
        response.errorStatus === 401 ||
        response.errorStatus === 403 ||
        topScore >= AUTO_MATCH_REVIEW_THRESHOLD
      ) {
        break;
      }
    }

    return bestResponse!;
  },

  async enrichCandidate(
    candidate: MetadataCandidate,
  ): Promise<{ candidate: MetadataCandidate; enriched: boolean }> {
    if (candidate.source !== 'TMDB') {
      return { candidate, enriched: true };
    }

    const parsed = parseTmdbExternalId(candidate.externalId);
    if (!parsed) {
      return { candidate, enriched: true };
    }

    const tmdbKey = SettingsService.getTmdbApiKey();
    if (!tmdbKey) {
      return { candidate, enriched: false };
    }

    const url = `${TMDB_BASE_URL}/${parsed.mediaType}/${parsed.id}?api_key=${encodeURIComponent(tmdbKey)}&append_to_response=credits`;
    try {
      const payload = await fetchJsonWithTimeout<TmdbMovieDetailPayload | TmdbTvDetailPayload>(
        url,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
        },
      );
      return {
        candidate: applyTmdbDetails(candidate, payload),
        enriched: true,
      };
    } catch {
      return { candidate, enriched: false };
    }
  },
};
