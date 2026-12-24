import { MOCK_METADATA_CATALOG } from '../src/data/seed';
import {
  buildMonogram,
  coverStyleForMediaType,
  parseYear,
  scoreMatch,
  searchFallbackCatalog,
  type MetadataProviderStatus,
  type MetadataSearchResponse,
} from '../src/domain/metadata';
import type { MediaType, MetadataCandidate } from '../src/domain/types';
import { MEDIA_TYPE_META } from '../src/domain/types';

export const DEFAULT_OPEN_LIBRARY_BASE_URL = 'https://openlibrary.org';
export const DEFAULT_MUSICBRAINZ_BASE_URL = 'https://musicbrainz.org';
export const DEFAULT_TMDB_BASE_URL = 'https://api.themoviedb.org/3';
export const DEFAULT_IGDB_BASE_URL = 'https://api.igdb.com/v4';
export const DEFAULT_MUSICBRAINZ_USER_AGENT =
  'BookshelfBeaver/0.1 (local self-hosted app)';
const DEFAULT_TIMEOUT_MS = 4000;

export interface MetadataConfig {
  mode?: 'live' | 'fallback';
  tmdbApiKey?: string;
  tmdbBaseUrl?: string;
  igdbClientId?: string;
  igdbAccessToken?: string;
  igdbBaseUrl?: string;
  openLibraryBaseUrl?: string;
  musicBrainzBaseUrl?: string;
  musicBrainzUserAgent?: string;
  timeoutMs?: number;
}

export interface MetadataServiceOptions {
  config?: MetadataConfig;
  fetchImpl?: typeof fetch;
}

export function loadMetadataConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): MetadataConfig {
  return {
    mode: env.METADATA_MODE?.trim().toLowerCase() === 'fallback' ? 'fallback' : 'live',
    tmdbApiKey: env.TMDB_API_KEY?.trim() || undefined,
    tmdbBaseUrl: env.TMDB_BASE_URL?.trim() || DEFAULT_TMDB_BASE_URL,
    igdbClientId: env.IGDB_CLIENT_ID?.trim() || undefined,
    igdbAccessToken: env.IGDB_ACCESS_TOKEN?.trim() || undefined,
    igdbBaseUrl: env.IGDB_BASE_URL?.trim() || DEFAULT_IGDB_BASE_URL,
    openLibraryBaseUrl:
      env.OPEN_LIBRARY_BASE_URL?.trim() || DEFAULT_OPEN_LIBRARY_BASE_URL,
    musicBrainzBaseUrl:
      env.MUSICBRAINZ_BASE_URL?.trim() || DEFAULT_MUSICBRAINZ_BASE_URL,
    musicBrainzUserAgent:
      env.MUSICBRAINZ_USER_AGENT?.trim() || DEFAULT_MUSICBRAINZ_USER_AGENT,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function finalizeConfidence(
  query: string,
  candidate: MetadataCandidate,
  fallbackScore = 0.75,
): MetadataCandidate {
  const scored = scoreMatch(query, candidate);
  return {
    ...candidate,
    confidence: scored > 0 ? scored : fallbackScore,
  };
}

// --- TMDB (Movies & TV) ---

interface TmdbSearchPayload {
  results?: Array<{
    id: number;
    title?: string;
    name?: string;
    original_title?: string;
    original_name?: string;
    release_date?: string;
    first_air_date?: string;
    overview?: string;
    vote_average?: number;
  }>;
}

export function mapTmdbResults(
  payload: TmdbSearchPayload,
  query: string,
  mediaType: 'movie' | 'tv',
): MetadataCandidate[] {
  const items = payload.results ?? [];
  const style = coverStyleForMediaType(mediaType);

  return items
    .slice(0, 8)
    .map((item): MetadataCandidate | null => {
      const title =
        (mediaType === 'movie'
          ? item.title ?? item.original_title
          : item.name ?? item.original_name)?.trim();
      if (!title) return null;

      const year = parseYear(
        mediaType === 'movie' ? item.release_date : item.first_air_date,
      );
      const rating =
        typeof item.vote_average === 'number' && item.vote_average > 0
          ? roundOneDecimal(item.vote_average)
          : undefined;
      const subtitle =
        mediaType === 'movie'
          ? `TMDB Movie${year ? ` · ${year}` : ''}`
          : `TMDB TV Series${year ? ` · ${year}` : ''}`;

      const base: MetadataCandidate = {
        externalId: `tmdb-${mediaType}-${item.id}`,
        source: 'TMDB',
        mediaType,
        title,
        year,
        confidence: 0.75,
        subtitle,
        ...style,
        coverMonogram: buildMonogram(title),
        metadata:
          mediaType === 'movie'
            ? {
                mediaType: 'movie',
                director: 'Unknown',
                cast: [],
                genres: [],
                rating,
                synopsis: item.overview?.trim() ?? '',
              }
            : {
                mediaType: 'tv',
                creator: 'Unknown',
                cast: [],
                totalSeasons: 1,
                status: 'Unknown',
                genres: [],
                rating,
                synopsis: item.overview?.trim() ?? '',
              },
      };

      return finalizeConfidence(query, base);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

// --- Open Library (Books) ---

interface OpenLibrarySearchPayload {
  docs?: Array<{
    key?: string;
    title?: string;
    author_name?: string[];
    first_publish_year?: number;
    publisher?: string[];
    isbn?: string[];
    number_of_pages_median?: number;
    subject?: string[];
    ratings_average?: number;
  }>;
}

export function mapOpenLibraryResults(
  payload: OpenLibrarySearchPayload,
  query: string,
): MetadataCandidate[] {
  const docs = payload.docs ?? [];
  const style = coverStyleForMediaType('book');

  return docs
    .slice(0, 8)
    .map((doc): MetadataCandidate | null => {
      const title = doc.title?.trim();
      if (!title) return null;

      const authors = doc.author_name?.filter(Boolean).slice(0, 5) ?? [];
      const subtitle =
        authors.length > 0 ? authors.join(', ') : 'Open Library Book';
      const externalKey = (doc.key ?? title)
        .replace(/^\/+/, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-');
      const rating =
        typeof doc.ratings_average === 'number' && doc.ratings_average > 0
          ? roundOneDecimal(doc.ratings_average)
          : undefined;

      const base: MetadataCandidate = {
        externalId: `ol-${externalKey}`,
        source: 'Open Library',
        mediaType: 'book',
        title,
        year: parseYear(doc.first_publish_year),
        confidence: 0.75,
        subtitle,
        ...style,
        coverMonogram: buildMonogram(title),
        metadata: {
          mediaType: 'book',
          authors: authors.length > 0 ? authors : ['Unknown'],
          publisher: doc.publisher?.[0] ?? 'Unknown',
          isbn: doc.isbn?.[0],
          pageCount: doc.number_of_pages_median,
          genres: doc.subject?.filter(Boolean).slice(0, 4) ?? [],
          rating,
          synopsis: '',
        },
      };

      return finalizeConfidence(query, base);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

// --- IGDB (Video Games) ---

interface IgdbGameItem {
  id: number;
  name?: string;
  first_release_date?: number;
  summary?: string;
  rating?: number;
  genres?: Array<{ name?: string }>;
  platforms?: Array<{ name?: string }>;
  involved_companies?: Array<{
    developer?: boolean;
    publisher?: boolean;
    company?: { name?: string };
  }>;
}

export function mapIgdbResults(
  items: IgdbGameItem[],
  query: string,
): MetadataCandidate[] {
  const style = coverStyleForMediaType('game');

  return items
    .slice(0, 8)
    .map((game): MetadataCandidate | null => {
      const title = game.name?.trim();
      if (!title) return null;

      const companies = game.involved_companies ?? [];
      const developer =
        companies.find((c) => c.developer && c.company?.name)?.company?.name ??
        'Unknown';
      const publisher =
        companies.find((c) => c.publisher && c.company?.name)?.company?.name ??
        'Unknown';
      const platforms =
        game.platforms
          ?.map((p) => p.name?.trim())
          .filter((name): name is string => Boolean(name)) ?? [];
      const genres =
        game.genres
          ?.map((g) => g.name?.trim())
          .filter((name): name is string => Boolean(name))
          .slice(0, 4) ?? [];
      const year =
        typeof game.first_release_date === 'number'
          ? parseYear(new Date(game.first_release_date * 1000).getUTCFullYear())
          : undefined;
      const rating =
        typeof game.rating === 'number' && game.rating > 0
          ? roundOneDecimal(game.rating / 10)
          : undefined;
      const subtitle =
        developer !== 'Unknown'
          ? developer
          : platforms.length > 0
            ? platforms.slice(0, 3).join(', ')
            : 'IGDB Game';

      const base: MetadataCandidate = {
        externalId: `igdb-${game.id}`,
        source: 'IGDB',
        mediaType: 'game',
        title,
        year,
        confidence: 0.75,
        subtitle,
        ...style,
        coverMonogram: buildMonogram(title),
        metadata: {
          mediaType: 'game',
          developer,
          publisher,
          platforms,
          genres,
          rating,
          synopsis: game.summary?.trim() ?? '',
        },
      };

      return finalizeConfidence(query, base);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

// --- MusicBrainz (Music Albums) ---

interface MusicBrainzSearchPayload {
  'release-groups'?: Array<{
    id: string;
    title?: string;
    'first-release-date'?: string;
    'primary-type'?: string;
    score?: number;
    'artist-credit'?: Array<{
      name?: string;
      artist?: { name?: string };
    }>;
    tags?: Array<{ name?: string }>;
  }>;
}

export function mapMusicBrainzResults(
  payload: MusicBrainzSearchPayload,
  query: string,
): MetadataCandidate[] {
  const groups = payload['release-groups'] ?? [];
  const style = coverStyleForMediaType('music');

  return groups
    .slice(0, 8)
    .map((rg): MetadataCandidate | null => {
      const title = rg.title?.trim();
      if (!title) return null;

      const artists =
        rg['artist-credit']
          ?.map((ac) => (ac.name ?? ac.artist?.name)?.trim())
          .filter((name): name is string => Boolean(name)) ?? [];
      const artist = artists.length > 0 ? artists.join(', ') : 'Unknown Artist';
      const primaryType = rg['primary-type']?.trim();
      const subtitle = primaryType ? `${artist} · ${primaryType}` : artist;
      const genres =
        rg.tags
          ?.map((t) => t.name?.trim())
          .filter((name): name is string => Boolean(name))
          .slice(0, 4) ?? [];
      const apiScore =
        typeof rg.score === 'number' && rg.score > 0
          ? Math.min(0.95, rg.score / 100)
          : 0.75;

      const base: MetadataCandidate = {
        externalId: `mb-${rg.id}`,
        source: 'MusicBrainz',
        mediaType: 'music',
        title,
        year: parseYear(rg['first-release-date']),
        confidence: apiScore,
        subtitle,
        ...style,
        coverMonogram: buildMonogram(title),
        metadata: {
          mediaType: 'music',
          artist,
          label: 'Unknown',
          genres,
          tracklist: [],
          synopsis: primaryType
            ? `${primaryType} imported from MusicBrainz.`
            : undefined,
        },
      };

      return finalizeConfidence(query, base, apiScore);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

// --- Service Factory ---

async function fetchJsonWithTimeout<T>(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function createMetadataService(options: MetadataServiceOptions = {}) {
  const config: MetadataConfig = {
    ...loadMetadataConfigFromEnv(),
    ...options.config,
  };
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  function getProviderStatuses(): MetadataProviderStatus[] {
    const tmdbConfigured = Boolean(config.tmdbApiKey);
    const igdbConfigured = Boolean(config.igdbClientId && config.igdbAccessToken);

    return [
      {
        source: 'TMDB',
        mediaTypes: ['movie', 'tv'],
        configured: tmdbConfigured,
        requiresApiKey: true,
        notice: tmdbConfigured
          ? undefined
          : 'TMDB_API_KEY is not configured. Using local fallback catalog.',
      },
      {
        source: 'Open Library',
        mediaTypes: ['book'],
        configured: true,
        requiresApiKey: false,
      },
      {
        source: 'IGDB',
        mediaTypes: ['game'],
        configured: igdbConfigured,
        requiresApiKey: true,
        notice: igdbConfigured
          ? undefined
          : 'IGDB_CLIENT_ID and IGDB_ACCESS_TOKEN are not configured. Using local fallback catalog.',
      },
      {
        source: 'MusicBrainz',
        mediaTypes: ['music'],
        configured: true,
        requiresApiKey: false,
      },
    ];
  }

  function fallback(
    query: string,
    mediaType: MediaType,
    notice?: string,
  ): MetadataSearchResponse {
    return {
      source: MEDIA_TYPE_META[mediaType].source,
      mode: 'fallback',
      notice,
      candidates: searchFallbackCatalog(MOCK_METADATA_CATALOG, query, mediaType),
    };
  }

  async function search(
    query: string,
    mediaType: MediaType,
  ): Promise<MetadataSearchResponse> {
    const clean = query.trim();
    const source = MEDIA_TYPE_META[mediaType].source;

    if (!clean) {
      return fallback(clean, mediaType);
    }

    if (config.mode === 'fallback') {
      return fallback(
        clean,
        mediaType,
        'Metadata mode is set to fallback. Showing local catalog results.',
      );
    }

    try {
      if (mediaType === 'movie' || mediaType === 'tv') {
        if (!config.tmdbApiKey) {
          return fallback(
            clean,
            mediaType,
            'TMDB is not configured (missing TMDB_API_KEY). Showing fallback results.',
          );
        }
        const base = trimTrailingSlash(config.tmdbBaseUrl ?? DEFAULT_TMDB_BASE_URL);
        const endpoint = mediaType === 'movie' ? 'search/movie' : 'search/tv';
        const url = `${base}/${endpoint}?api_key=${encodeURIComponent(config.tmdbApiKey)}&query=${encodeURIComponent(clean)}`;
        const payload = await fetchJsonWithTimeout<TmdbSearchPayload>(
          fetchImpl,
          url,
          { method: 'GET', headers: { Accept: 'application/json' } },
          timeoutMs,
        );
        return {
          source,
          mode: 'live',
          candidates: mapTmdbResults(payload, clean, mediaType),
        };
      }

      if (mediaType === 'book') {
        const base = trimTrailingSlash(
          config.openLibraryBaseUrl ?? DEFAULT_OPEN_LIBRARY_BASE_URL,
        );
        const url = `${base}/search.json?q=${encodeURIComponent(clean)}&limit=8`;
        const payload = await fetchJsonWithTimeout<OpenLibrarySearchPayload>(
          fetchImpl,
          url,
          { method: 'GET', headers: { Accept: 'application/json' } },
          timeoutMs,
        );
        return {
          source,
          mode: 'live',
          candidates: mapOpenLibraryResults(payload, clean),
        };
      }

      if (mediaType === 'game') {
        if (!config.igdbClientId || !config.igdbAccessToken) {
          return fallback(
            clean,
            mediaType,
            'IGDB is not configured (missing IGDB_CLIENT_ID / IGDB_ACCESS_TOKEN). Showing fallback results.',
          );
        }
        const base = trimTrailingSlash(config.igdbBaseUrl ?? DEFAULT_IGDB_BASE_URL);
        const url = `${base}/games`;
        const escaped = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const body = `search "${escaped}"; fields id,name,first_release_date,summary,rating,genres.name,platforms.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name; limit 8;`;
        const payload = await fetchJsonWithTimeout<IgdbGameItem[]>(
          fetchImpl,
          url,
          {
            method: 'POST',
            headers: {
              'Client-ID': config.igdbClientId,
              Authorization: `Bearer ${config.igdbAccessToken}`,
              'Content-Type': 'text/plain',
              Accept: 'application/json',
            },
            body,
          },
          timeoutMs,
        );
        return {
          source,
          mode: 'live',
          candidates: mapIgdbResults(payload, clean),
        };
      }

      // music (MusicBrainz)
      const base = trimTrailingSlash(
        config.musicBrainzBaseUrl ?? DEFAULT_MUSICBRAINZ_BASE_URL,
      );
      const url = `${base}/ws/2/release-group?query=${encodeURIComponent(clean)}&fmt=json&limit=8`;
      const payload = await fetchJsonWithTimeout<MusicBrainzSearchPayload>(
        fetchImpl,
        url,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent':
              config.musicBrainzUserAgent ?? DEFAULT_MUSICBRAINZ_USER_AGENT,
          },
        },
        timeoutMs,
      );
      return {
        source,
        mode: 'live',
        candidates: mapMusicBrainzResults(payload, clean),
      };
    } catch (err) {
      const reason =
        err instanceof Error && err.name === 'AbortError'
          ? 'request timed out'
          : err instanceof Error
            ? err.message
            : 'upstream error';
      return fallback(
        clean,
        mediaType,
        `${source} is unavailable (${reason}). Showing fallback results.`,
      );
    }
  }

  return {
    getProviderStatuses,
    search,
  };
}
