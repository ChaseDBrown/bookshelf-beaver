import { MOCK_METADATA_CATALOG } from '../data/seed';
import {
  scoreMatch,
  searchFallbackCatalog,
  type MetadataSearchResponse,
} from '../domain/metadata';
import type { MediaType, MetadataCandidate, MetadataSourceName } from '../domain/types';
import { MEDIA_TYPE_META } from '../domain/types';

let lastNotice: string | undefined;

/**
 * Metadata Source adapter (TMDB, Open Library, IGDB, MusicBrainz).
 * Queries the local backend proxy at /api/metadata/search and degrades gracefully
 * to the local fallback catalog when providers are unconfigured or unreachable.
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

    try {
      const params = new URLSearchParams({
        query: clean,
        mediaType,
      });
      const res = await fetch(`/api/metadata/search?${params.toString()}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as MetadataSearchResponse;
      lastNotice = data.notice;
      return {
        source: data.source ?? source,
        mode: data.mode ?? 'live',
        notice: data.notice,
        candidates: Array.isArray(data.candidates) ? data.candidates : [],
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'network error';
      const notice = `${source} metadata proxy is unavailable (${reason}). Showing fallback results.`;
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
