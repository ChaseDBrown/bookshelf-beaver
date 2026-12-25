import {
  buildDefaultMetadata,
  buildMonogram,
  coverStyleForMediaType,
} from './title';
import type {
  MatchReviewReason,
  MediaType,
  MetadataCandidate,
  MetadataSourceName,
  TvMetadata,
} from './types';
import { MEDIA_TYPE_META } from './types';

export const AUTO_MATCH_MIN_CONFIDENCE = 0.7;
export const AUTO_MATCH_REVIEW_THRESHOLD = 0.85;
export const AUTO_MATCH_TIE_DELTA = 0.05;

export interface AutoMatchEvaluation {
  candidate?: MetadataCandidate;
  reviewReasons: MatchReviewReason[];
}

export type MetadataSearchMode = 'live' | 'fallback';

export interface MetadataSearchResponse {
  source: MetadataSourceName;
  mode: MetadataSearchMode;
  notice?: string;
  candidates: MetadataCandidate[];
  errorStatus?: number;
}

export function parseYear(value?: string | number | null): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const year = Math.trunc(value);
    return year > 1800 && year < 2200 ? year : undefined;
  }
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})/);
    if (match) {
      const year = Number(match[1]);
      return year > 1800 && year < 2200 ? year : undefined;
    }
  }
  return undefined;
}

const INVERTED_ARTICLE_RE = /^([^:(]+),\s*(the|an?)(?=\s*$|\s*:|\s+[-–—]\s+|\s*\()/i;
const SPACED_DASH_RE = /\s+[-–—]\s+/g;

export function normalizeInvertedArticle(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(INVERTED_ARTICLE_RE);
  if (!match) return trimmed;
  const [, main, article] = match;
  const rest = trimmed.slice(match[0].length);
  return `${article} ${main.trimEnd()}${rest}`;
}

export function normalizeForMatch(value: string): string {
  return normalizeInvertedArticle(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(the|a|an)\s+/, '');
}

function swapAmpersandAnd(value: string): string | undefined {
  if (value.includes('&')) {
    return value.replace(/\s*&\s*/g, ' and ').replace(/\s{2,}/g, ' ').trim();
  }
  if (/\band\b/i.test(value)) {
    return value.replace(/\band\b/gi, '&').replace(/\s{2,}/g, ' ').trim();
  }
  return undefined;
}

function replaceSpacedDashWithColon(value: string): string | undefined {
  if (!SPACED_DASH_RE.test(value)) return undefined;
  SPACED_DASH_RE.lastIndex = 0;
  return value.replace(SPACED_DASH_RE, ': ').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Returns the inverted-article-normalized primary query followed by up to
 * `maxAlternates` alternate queries swapping `&` ↔ `and` and spaced dashes ↔ `: `.
 */
export function buildSearchQueryVariants(query: string, maxAlternates = 2): string[] {
  const primary = normalizeInvertedArticle(query);
  if (!primary) return [];

  const variants: string[] = [primary];
  const seen = new Set<string>([primary.toLowerCase()]);
  const addVariant = (candidate?: string) => {
    if (!candidate || variants.length - 1 >= maxAlternates) return;
    const key = candidate.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    variants.push(candidate);
  };

  const ampSwapped = swapAmpersandAnd(primary);
  const dashSwapped = replaceSpacedDashWithColon(primary);
  addVariant(ampSwapped);
  addVariant(dashSwapped);
  if (ampSwapped && dashSwapped) {
    addVariant(replaceSpacedDashWithColon(ampSwapped));
  }

  return variants;
}

export function scoreMatch(
  query: string,
  candidate: Pick<MetadataCandidate, 'title' | 'subtitle' | 'confidence'>,
): number {
  const q = normalizeForMatch(query);
  if (!q) return candidate.confidence;
  const title = normalizeForMatch(candidate.title);
  const subtitle = normalizeForMatch(candidate.subtitle);
  if (title === q) return 0.99;
  if (title.includes(q)) return 0.94;
  if (q.includes(title)) return 0.9;
  if (subtitle.includes(q)) return 0.82;
  const qTokens = q.split(/\s+/).filter(Boolean);
  const hits = qTokens.filter((t) => title.includes(t) || subtitle.includes(t)).length;
  if (hits > 0) return Math.min(0.89, 0.5 + (hits / qTokens.length) * 0.4);
  return 0;
}

export function evaluateAutoMatch(
  query: string,
  candidates: MetadataCandidate[],
  options: {
    year?: number;
    mediaType?: MediaType;
    /** Score candidates with scoreMatch instead of trusting candidate.confidence */
    rescore?: boolean;
  } = {},
): AutoMatchEvaluation {
  const pool = options.mediaType
    ? candidates.filter((c) => c.mediaType === options.mediaType)
    : candidates;

  const eligible = pool
    .map((candidate) => {
      const confidence = options.rescore ? scoreMatch(query, candidate) : candidate.confidence;
      return { ...candidate, confidence };
    })
    .filter((c) => c.confidence >= AUTO_MATCH_MIN_CONFIDENCE)
    .sort((a, b) => b.confidence - a.confidence);

  if (eligible.length === 0) {
    return { reviewReasons: [] };
  }

  const topScore = eligible[0].confidence;
  const closeCandidates = eligible.filter(
    (c) => topScore - c.confidence <= AUTO_MATCH_TIE_DELTA,
  );

  let selected = eligible[0];
  let tieResolvedByYear = false;

  if (options.year !== undefined && closeCandidates.length > 1) {
    const yearMatches = closeCandidates.filter(
      (c) => c.year !== undefined && Math.abs(c.year - options.year!) <= 1,
    );
    if (yearMatches.length === 1) {
      selected = yearMatches[0];
      tieResolvedByYear = true;
    }
  }

  const reviewReasons: MatchReviewReason[] = [];

  if (!tieResolvedByYear && closeCandidates.length > 1) {
    reviewReasons.push('ambiguous_match');
  }
  if (selected.confidence < AUTO_MATCH_REVIEW_THRESHOLD) {
    reviewReasons.push('low_confidence');
  }
  if (
    options.year !== undefined &&
    selected.year !== undefined &&
    Math.abs(selected.year - options.year) > 1
  ) {
    reviewReasons.push('year_mismatch');
  }

  const nq = normalizeForMatch(query);
  const nt = normalizeForMatch(selected.title);
  if (nq && nt && nq !== nt && (nt.includes(nq) || nq.includes(nt))) {
    reviewReasons.push('substring_match');
  }

  return { candidate: selected, reviewReasons };
}

export function findBestMatch(
  catalog: MetadataCandidate[],
  title: string,
  mediaType: MediaType,
  year?: number,
): MetadataCandidate | undefined {
  return evaluateAutoMatch(title, catalog, {
    mediaType,
    year,
    rescore: true,
  }).candidate;
}

export function searchFallbackCatalog(
  catalog: MetadataCandidate[],
  query: string,
  mediaType?: MediaType,
): MetadataCandidate[] {
  const pool = mediaType
    ? catalog.filter((c) => c.mediaType === mediaType)
    : catalog;

  const clean = query.trim();
  if (!clean) {
    return pool;
  }

  const scored = pool
    .map((candidate) => ({
      candidate,
      score: scoreMatch(clean, candidate),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => ({
      ...entry.candidate,
      confidence: entry.score,
    }));

  if (scored.length === 0 && mediaType) {
    const source = MEDIA_TYPE_META[mediaType].source;
    const mono = buildMonogram(clean);
    const { coverGradient, coverAccent } = coverStyleForMediaType(mediaType);
    return [
      {
        externalId: `${source.toLowerCase().replace(/\s+/g, '-')}-sim-1`,
        source,
        mediaType,
        title: clean,
        year: 2024,
        confidence: 0.91,
        subtitle: `Simulated ${source} match`,
        coverGradient,
        coverAccent,
        coverMonogram: mono,
        metadata:
          mediaType === 'movie'
            ? {
                mediaType: 'movie',
                director: 'Sample Director',
                cast: ['Lead Actor', 'Supporting Actor'],
                runtimeMinutes: 118,
                genres: ['Drama'],
                rating: 7.7,
                synopsis: `Simulated metadata imported from ${source} for "${clean}".`,
              }
            : mediaType === 'tv'
              ? {
                  mediaType: 'tv',
                  creator: 'Sample Creator',
                  cast: ['Lead Actor', 'Ensemble Cast'],
                  totalSeasons: 3,
                  status: 'Returning Series',
                  genres: ['Drama'],
                  rating: 8.1,
                  synopsis: `Simulated TV series metadata imported from ${source} for "${clean}".`,
                }
              : mediaType === 'book'
                ? {
                    mediaType: 'book',
                    authors: ['Sample Author'],
                    publisher: 'Sample Press',
                    isbn: '978-0000000000',
                    pageCount: 320,
                    genres: ['Fiction'],
                    rating: 4.2,
                    synopsis: `Simulated book metadata imported from ${source} for "${clean}".`,
                  }
                : mediaType === 'game'
                  ? {
                      mediaType: 'game',
                      developer: 'Sample Studio',
                      publisher: 'Sample Publisher',
                      platforms: ['PC', 'Nintendo Switch', 'PS5'],
                      genres: ['Adventure'],
                      rating: 8.4,
                      synopsis: `Simulated game metadata imported from ${source} for "${clean}".`,
                    }
                  : {
                      mediaType: 'music',
                      artist: 'Sample Artist',
                      label: 'Sample Records',
                      genres: ['Indie'],
                      rating: 4.3,
                      synopsis: `Simulated album metadata imported from ${source} for "${clean}".`,
                      tracklist: [
                        { trackNumber: 1, title: 'Opening Track', duration: '3:42' },
                        { trackNumber: 2, title: 'Second Movement', duration: '4:15' },
                        { trackNumber: 3, title: 'Closing Echo', duration: '5:01' },
                      ],
                    },
      },
      ...pool.slice(0, 2).map((c) => ({ ...c, confidence: Math.min(c.confidence, 0.58) })),
    ];
  }

  return scored;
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

const TMDB_POSTER_BASE_URL = 'https://image.tmdb.org/t/p/w342';
const TMDB_CAST_LIMIT = 8;
const TMDB_LIVE_EXTERNAL_ID_RE = /^tmdb-(movie|tv)-(\d+)$/;

export function parseTmdbExternalId(
  externalId: string,
): { mediaType: 'movie' | 'tv'; id: string } | null {
  const match = externalId.match(TMDB_LIVE_EXTERNAL_ID_RE);
  if (!match) return null;
  return {
    mediaType: match[1] as 'movie' | 'tv',
    id: match[2],
  };
}

export interface TmdbCreditPerson {
  name?: string | null;
  job?: string | null;
}

export interface TmdbGenre {
  id?: number;
  name?: string | null;
}

export interface TmdbDetailBasePayload {
  overview?: string | null;
  vote_average?: number | null;
  poster_path?: string | null;
  genres?: TmdbGenre[] | null;
  credits?: {
    cast?: TmdbCreditPerson[] | null;
    crew?: TmdbCreditPerson[] | null;
  } | null;
}

export interface TmdbMovieDetailPayload extends TmdbDetailBasePayload {
  release_date?: string | null;
  runtime?: number | null;
}

export interface TmdbTvDetailPayload extends TmdbDetailBasePayload {
  first_air_date?: string | null;
  number_of_seasons?: number | null;
  status?: string | null;
  type?: string | null;
  created_by?: Array<{ name?: string | null }> | null;
}

function mapTmdbCast(cast?: TmdbCreditPerson[] | null): string[] {
  if (!cast) return [];
  return cast
    .map((person) => person.name?.trim())
    .filter((name): name is string => Boolean(name))
    .slice(0, TMDB_CAST_LIMIT);
}

function mapTmdbGenres(genres?: TmdbGenre[] | null): string[] {
  if (!genres) return [];
  return genres
    .map((genre) => genre.name?.trim())
    .filter((name): name is string => Boolean(name));
}

function mapTmdbTvStatus(
  status?: string | null,
  type?: string | null,
): TvMetadata['status'] {
  if (type?.trim().toLowerCase() === 'miniseries') {
    return 'Limited Series';
  }
  const normalized = status?.trim();
  if (normalized === 'Ended' || normalized === 'Canceled') {
    return 'Ended';
  }
  if (normalized === 'Returning Series') {
    return 'Returning Series';
  }
  return 'Unknown';
}

function resolveTmdbPosterUrl(posterPath?: string | null): string | undefined {
  const trimmed = posterPath?.trim();
  if (!trimmed) return undefined;
  return `${TMDB_POSTER_BASE_URL}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

export function applyTmdbDetails(
  candidate: MetadataCandidate,
  payload: TmdbMovieDetailPayload | TmdbTvDetailPayload,
): MetadataCandidate {
  const coverImageUrl = resolveTmdbPosterUrl(payload.poster_path) ?? candidate.coverImageUrl;
  const synopsis = payload.overview?.trim() || candidate.metadata.synopsis || '';
  const rating =
    typeof payload.vote_average === 'number' && payload.vote_average > 0
      ? roundOneDecimal(payload.vote_average)
      : candidate.metadata.rating;
  const genres = mapTmdbGenres(payload.genres);
  const cast = mapTmdbCast(payload.credits?.cast);

  if (candidate.metadata.mediaType === 'movie') {
    const moviePayload = payload as TmdbMovieDetailPayload;
    const directors = (moviePayload.credits?.crew ?? [])
      .filter((person) => person.job?.trim() === 'Director')
      .map((person) => person.name?.trim())
      .filter((name): name is string => Boolean(name));
    const director = directors.length > 0 ? directors.join(', ') : candidate.metadata.director;
    const runtimeMinutes =
      typeof moviePayload.runtime === 'number' &&
      Number.isFinite(moviePayload.runtime) &&
      moviePayload.runtime > 0
        ? Math.trunc(moviePayload.runtime)
        : candidate.metadata.runtimeMinutes;
    const year = candidate.year ?? parseYear(moviePayload.release_date);

    return {
      ...candidate,
      ...(year !== undefined ? { year } : {}),
      ...(coverImageUrl ? { coverImageUrl } : {}),
      metadata: {
        ...candidate.metadata,
        director,
        cast: cast.length > 0 ? cast : candidate.metadata.cast,
        ...(runtimeMinutes !== undefined ? { runtimeMinutes } : {}),
        genres: genres.length > 0 ? genres : candidate.metadata.genres,
        ...(rating !== undefined ? { rating } : {}),
        synopsis,
      },
    };
  }

  if (candidate.metadata.mediaType === 'tv') {
    const tvPayload = payload as TmdbTvDetailPayload;
    const creators = (tvPayload.created_by ?? [])
      .map((person) => person.name?.trim())
      .filter((name): name is string => Boolean(name));
    const creator = creators.length > 0 ? creators.join(', ') : candidate.metadata.creator;
    const totalSeasons =
      typeof tvPayload.number_of_seasons === 'number' &&
      Number.isFinite(tvPayload.number_of_seasons) &&
      tvPayload.number_of_seasons > 0
        ? Math.max(1, Math.trunc(tvPayload.number_of_seasons))
        : candidate.metadata.totalSeasons;
    const status = mapTmdbTvStatus(tvPayload.status, tvPayload.type);
    const year = candidate.year ?? parseYear(tvPayload.first_air_date);

    return {
      ...candidate,
      ...(year !== undefined ? { year } : {}),
      ...(coverImageUrl ? { coverImageUrl } : {}),
      metadata: {
        ...candidate.metadata,
        creator,
        cast: cast.length > 0 ? cast : candidate.metadata.cast,
        totalSeasons,
        status,
        genres: genres.length > 0 ? genres : candidate.metadata.genres,
        ...(rating !== undefined ? { rating } : {}),
        synopsis,
      },
    };
  }

  return candidate;
}

export interface TmdbSearchPayload {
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
    poster_path?: string | null;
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
      const posterPath = item.poster_path?.trim();
      const coverImageUrl = posterPath
        ? `${TMDB_POSTER_BASE_URL}${posterPath.startsWith('/') ? posterPath : `/${posterPath}`}`
        : undefined;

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
        ...(coverImageUrl ? { coverImageUrl } : {}),
        metadata: buildDefaultMetadata(mediaType, {
          rating,
          synopsis: item.overview?.trim() ?? '',
        }),
      };

      return finalizeConfidence(query, base);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

export interface OpenLibrarySearchPayload {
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
        metadata: buildDefaultMetadata('book', {
          authors: authors.length > 0 ? authors : ['Unknown'],
          publisher: doc.publisher?.[0] ?? 'Unknown',
          isbn: doc.isbn?.[0],
          pageCount: doc.number_of_pages_median,
          genres: doc.subject?.filter(Boolean).slice(0, 4) ?? [],
          rating,
          synopsis: '',
        }),
      };

      return finalizeConfidence(query, base);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

export interface MusicBrainzSearchPayload {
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
        metadata: buildDefaultMetadata('music', {
          creator: artist,
          genres,
          synopsis: primaryType
            ? `${primaryType} imported from MusicBrainz.`
            : undefined,
        }),
      };

      return finalizeConfidence(query, base, apiScore);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

export interface ComicVineSearchPayload {
  results?: Array<{
    id?: number;
    name?: string;
    start_year?: string | number | null;
    count_of_issues?: number | null;
    publisher?: { name?: string | null } | null;
    deck?: string | null;
  }>;
}

export function mapComicVineResults(
  payload: ComicVineSearchPayload,
  query: string,
): MetadataCandidate[] {
  const results = payload.results ?? [];
  const style = coverStyleForMediaType('comic');

  return results
    .slice(0, 8)
    .map((item): MetadataCandidate | null => {
      const title = item.name?.trim();
      if (!title || item.id === undefined) return null;

      const publisher = item.publisher?.name?.trim() || 'Unknown';
      const issueCount =
        typeof item.count_of_issues === 'number' && item.count_of_issues > 0
          ? item.count_of_issues
          : undefined;
      const subtitle = issueCount
        ? `${publisher} · ${issueCount} issues`
        : publisher;

      const base: MetadataCandidate = {
        externalId: `cv-${item.id}`,
        source: 'Comic Vine',
        mediaType: 'comic',
        title,
        year: parseYear(item.start_year),
        confidence: 0.78,
        subtitle,
        ...style,
        coverMonogram: buildMonogram(title),
        metadata: buildDefaultMetadata('comic', {
          publisher,
          totalIssues: issueCount,
          synopsis: item.deck?.trim() ?? '',
        }),
      };

      return finalizeConfidence(query, base, 0.78);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);
}

const WIKIDATA_COMMONS_FILE_BASE = 'https://commons.wikimedia.org/wiki/Special:FilePath/';
const WIKIDATA_MAX_LABEL_IDS = 50;
const WIKIDATA_VIDEO_GAME_CLASS_IDS = new Set([
  'Q7889', // video game
  'Q7058673', // video game remake
  'Q209163', // expansion pack
  'Q171048', // downloadable content
  'Q659563', // video game compilation
  'Q21125433', // free-to-play video game
  'Q1434304', // video game remaster
  'Q24829', // browser game
]);
const WIKIDATA_GAME_DESCRIPTION_RE =
  /\b(video\s*game|computer\s*game|action\s+role-playing|role-playing\s*game|action[- ]adventure\s+game|platform(?:er)?\s+game|first-person\s+shooter|real-time\s+strategy|metroidvania|roguelike|simulation\s+game)\b/i;

export interface WikidataSearchPayload {
  search?: Array<{
    id?: string;
    label?: string;
    description?: string;
  }>;
}

export interface WikidataSnak {
  snaktype?: string;
  datavalue?: {
    type?: string;
    value?:
      | string
      | {
          id?: string;
          time?: string;
        };
  };
}

export interface WikidataClaim {
  mainsnak?: WikidataSnak;
}

export interface WikidataEntity {
  id?: string;
  labels?: Record<string, { language?: string; value?: string }>;
  descriptions?: Record<string, { language?: string; value?: string }>;
  claims?: Record<string, WikidataClaim[]>;
}

export interface WikidataEntitiesPayload {
  entities?: Record<string, WikidataEntity>;
}

function getWikidataEntityIds(entity: WikidataEntity, property: string): string[] {
  const claims = entity.claims?.[property] ?? [];
  const ids: string[] = [];
  for (const claim of claims) {
    const value = claim.mainsnak?.datavalue?.value;
    if (value && typeof value === 'object' && typeof value.id === 'string' && value.id) {
      ids.push(value.id);
    }
  }
  return ids;
}

function getWikidataStringClaim(entity: WikidataEntity, property: string): string | undefined {
  const claims = entity.claims?.[property] ?? [];
  for (const claim of claims) {
    const value = claim.mainsnak?.datavalue?.value;
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function getWikidataEarliestYear(entity: WikidataEntity): number | undefined {
  const claims = entity.claims?.P577 ?? [];
  let earliest: number | undefined;
  for (const claim of claims) {
    const value = claim.mainsnak?.datavalue?.value;
    if (value && typeof value === 'object' && typeof value.time === 'string') {
      const normalized = value.time.replace(/^\+/, '');
      const year = parseYear(normalized);
      if (year !== undefined && (earliest === undefined || year < earliest)) {
        earliest = year;
      }
    }
  }
  return earliest;
}

function resolveWikimediaImageUrl(filename?: string): string | undefined {
  const trimmed = filename?.trim();
  if (!trimmed) return undefined;
  return `${WIKIDATA_COMMONS_FILE_BASE}${encodeURIComponent(trimmed.replace(/ /g, '_'))}?width=400`;
}

export function isWikidataVideoGameEntity(entity: WikidataEntity): boolean {
  const instanceIds = getWikidataEntityIds(entity, 'P31');
  if (instanceIds.some((id) => WIKIDATA_VIDEO_GAME_CLASS_IDS.has(id))) {
    return true;
  }
  const description = entity.descriptions?.en?.value?.trim();
  return Boolean(description && WIKIDATA_GAME_DESCRIPTION_RE.test(description));
}

export function collectWikidataLabelIds(
  entities: WikidataEntity[],
  limit = WIKIDATA_MAX_LABEL_IDS,
): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const addId = (id: string) => {
    if (ordered.length >= limit || seen.has(id)) return;
    seen.add(id);
    ordered.push(id);
  };

  // Prioritize developer/publisher labels before platforms/genres so key info always resolves.
  for (const prop of ['P178', 'P123', 'P400', 'P136'] as const) {
    for (const entity of entities) {
      for (const id of getWikidataEntityIds(entity, prop)) {
        addId(id);
      }
    }
  }

  return ordered;
}

export function extractWikidataLabelMap(
  payload: WikidataEntitiesPayload,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [id, entity] of Object.entries(payload.entities ?? {})) {
    const label = entity.labels?.en?.value?.trim();
    if (label) {
      map[id] = label;
    }
  }
  return map;
}

function resolveLabels(
  entity: WikidataEntity,
  property: string,
  labelMap: Record<string, string>,
): string[] {
  const resolved: string[] = [];
  const seen = new Set<string>();
  for (const id of getWikidataEntityIds(entity, property)) {
    const label = labelMap[id];
    if (label && !seen.has(label)) {
      seen.add(label);
      resolved.push(label);
    }
  }
  return resolved;
}

export function mapWikidataGameResults(
  entities: WikidataEntity[],
  labelMap: Record<string, string>,
  query: string,
  yearHint?: number,
): MetadataCandidate[] {
  const style = coverStyleForMediaType('game');

  const mapped = entities
    .map((entity): MetadataCandidate | null => {
      const id = entity.id?.trim();
      const title = entity.labels?.en?.value?.trim();
      if (!id || !title) return null;

      const year = getWikidataEarliestYear(entity);
      const developers = resolveLabels(entity, 'P178', labelMap);
      const publishers = resolveLabels(entity, 'P123', labelMap);
      const platforms = resolveLabels(entity, 'P400', labelMap);
      const genres = resolveLabels(entity, 'P136', labelMap);
      const developer = developers.length > 0 ? developers.join(', ') : 'Unknown';
      const publisher = publishers.length > 0 ? publishers.join(', ') : 'Unknown';
      const synopsis = entity.descriptions?.en?.value?.trim() ?? '';
      const coverImageUrl = resolveWikimediaImageUrl(
        getWikidataStringClaim(entity, 'P18') ?? getWikidataStringClaim(entity, 'P154'),
      );

      const subtitleParts: string[] = [];
      if (developers.length > 0) {
        subtitleParts.push(developer);
      }
      if (platforms.length > 0) {
        subtitleParts.push(platforms.slice(0, 3).join(', '));
      }
      const subtitle =
        subtitleParts.length > 0
          ? subtitleParts.join(' · ')
          : `Wikidata Video Game${year ? ` · ${year}` : ''}`;

      const base: MetadataCandidate = {
        externalId: `wd-${id}`,
        source: 'Wikidata',
        mediaType: 'game',
        title,
        year,
        confidence: 0.78,
        subtitle,
        ...style,
        coverMonogram: buildMonogram(title),
        ...(coverImageUrl ? { coverImageUrl } : {}),
        metadata: buildDefaultMetadata('game', {
          creator: developer,
          publisher,
          platforms,
          genres,
          synopsis,
        }),
      };

      return finalizeConfidence(query, base, 0.78);
    })
    .filter((c): c is MetadataCandidate => c !== null)
    .sort((a, b) => b.confidence - a.confidence);

  if (yearHint !== undefined && Number.isFinite(yearHint)) {
    const targetYear = Math.trunc(yearHint);
    const yearMatches = mapped.filter((c) => c.year === targetYear);
    if (yearMatches.length > 0) {
      return yearMatches.slice(0, 8);
    }
  }

  return mapped.slice(0, 8);
}
