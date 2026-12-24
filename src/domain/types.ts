export type MediaType = 'movie' | 'tv' | 'book' | 'comic' | 'game' | 'music';

export type HoldingKind = 'physical' | 'digital';

export type MatchStatus = 'matched' | 'needs_review' | 'unmatched';

export type MatchReviewReason =
  | 'low_confidence'
  | 'year_mismatch'
  | 'substring_match'
  | 'ambiguous_match';

export const MATCH_REVIEW_REASON_LABELS: Record<MatchReviewReason, string> = {
  low_confidence: 'Low confidence',
  year_mismatch: 'Year mismatch',
  substring_match: 'Partial title match',
  ambiguous_match: 'Multiple similar matches',
};

export interface ImportSourceSnapshot {
  title: string;
  year?: number;
  creatorHint?: string;
  publisherHint?: string;
  isbnHint?: string;
  platformOrFormat?: string;
  notes?: string;
  /** Raw CSV line or source file/folder path when available */
  rawSource?: string;
}

export type MetadataSourceName =
  | 'TMDB'
  | 'Open Library'
  | 'Wikidata'
  | 'MusicBrainz'
  | 'Comic Vine';

export type ThemeId = 'cinema-dark' | 'warm-bookshelf' | 'clean-catalog';

export interface Holding {
  id: string;
  kind: HoldingKind;
  platformOrFormat: string;
  notes?: string;
  /** Physical storage location (for physical Holdings only). */
  shelf?: string;
  /** For TV shows: specific season numbers covered by this Holding (1-indexed). */
  ownedSeasons?: number[];
  /** For TV shows: true when this Holding represents the complete series. */
  allSeasons?: boolean;
  /** For Comic Series: specific issue numbers covered by this Holding (1-indexed). */
  ownedIssues?: number[];
  acquiredAt?: string;
}

export interface Track {
  trackNumber: number;
  title: string;
  duration: string;
}

export interface MovieMetadata {
  mediaType: 'movie';
  director: string;
  cast: string[];
  runtimeMinutes?: number;
  genres: string[];
  rating?: number;
  synopsis: string;
}

export interface TvMetadata {
  mediaType: 'tv';
  creator: string;
  cast: string[];
  totalSeasons: number;
  status: 'Ended' | 'Returning Series' | 'Limited Series' | 'Unknown';
  genres: string[];
  rating?: number;
  synopsis: string;
}

export interface BookMetadata {
  mediaType: 'book';
  authors: string[];
  publisher: string;
  isbn?: string;
  pageCount?: number;
  series?: string;
  genres: string[];
  rating?: number;
  synopsis: string;
}

export interface GameMetadata {
  mediaType: 'game';
  developer: string;
  publisher: string;
  /** All known platforms for the Title (beyond just owned Holdings). */
  platforms: string[];
  genres: string[];
  rating?: number;
  synopsis: string;
}

export interface MusicMetadata {
  mediaType: 'music';
  artist: string;
  label: string;
  genres: string[];
  tracklist: Track[];
  rating?: number;
  synopsis?: string;
}

export interface ComicRun {
  label: string;
  writers: string[];
  artists: string[];
  startIssue?: number;
  endIssue?: number;
}

export interface ComicMetadata {
  mediaType: 'comic';
  publisher: string;
  imprint?: string;
  volume?: number;
  writers: string[];
  artists: string[];
  runs: ComicRun[];
  totalIssues?: number;
  status: 'Ongoing' | 'Ended' | 'Limited Series' | 'One-Shot' | 'Unknown';
  genres: string[];
  rating?: number;
  synopsis: string;
}

export type MediaMetadata =
  | MovieMetadata
  | TvMetadata
  | BookMetadata
  | ComicMetadata
  | GameMetadata
  | MusicMetadata;

export interface MatchInfo {
  status: MatchStatus;
  source?: MetadataSourceName;
  externalId?: string;
  confidence?: number;
  matchedAt?: string;
  reviewReasons?: MatchReviewReason[];
  sourceRow?: ImportSourceSnapshot;
}

export interface Title {
  id: string;
  mediaType: MediaType;
  title: string;
  year?: number;
  /** CSS gradient or image URL for cover art */
  coverGradient: string;
  coverAccent: string;
  coverMonogram: string;
  coverImageUrl?: string;
  match: MatchInfo;
  holdings: Holding[];
  listIds: string[];
  metadata: MediaMetadata;
  addedAt: string;
  userRating?: number;
}

export interface List {
  id: string;
  name: string;
  description?: string;
  color: string;
}

export const LIST_COLORS = ['#e59a38', '#4ea88a', '#6b9be8', '#c97b84', '#9c7fe0', '#d9724e'];

export interface MetadataCandidate {
  externalId: string;
  source: MetadataSourceName;
  mediaType: MediaType;
  title: string;
  year?: number;
  confidence: number;
  subtitle: string;
  coverGradient: string;
  coverAccent: string;
  coverMonogram: string;
  coverImageUrl?: string;
  metadata: MediaMetadata;
}

export type ImportSourceKind =
  | 'movies_csv'
  | 'tv_csv'
  | 'books_csv'
  | 'calibre_library'
  | 'comics_csv'
  | 'cbz_folder'
  | 'games_csv'
  | 'mp3_folder';

export type MergeResolution = 'attach_holding' | 'skip' | 'create_new';

export interface ImportDraftRow {
  id: string;
  mediaType: MediaType;
  title: string;
  year?: number;
  holdingKind: HoldingKind;
  platformOrFormat: string;
  notes?: string;
  ownedSeasons?: number[];
  allSeasons?: boolean;
  ownedIssues?: number[];
  /** Parsed List names from CSV tag/label/list columns */
  listNames?: string[];
  /** Extra parsed hints from CSV/Calibre/MP3 tags */
  creatorHint?: string;
  publisherHint?: string;
  isbnHint?: string;
  trackCountHint?: number;
  tracklistHint?: Track[];
  existingTitleId?: string;
  existingTitleName?: string;
  resolution: MergeResolution;
  autoMatchCandidate?: MetadataCandidate;
  /** Raw CSV line or source file/folder path when available */
  rawSource?: string;
  /** Review reasons computed during auto-matching */
  autoMatchReviewReasons?: MatchReviewReason[];
}

export const MEDIA_TYPE_META: Record<
  MediaType,
  { label: string; singular: string; source: MetadataSourceName; aspect: 'portrait' | 'square' }
> = {
  movie: { label: 'Movies', singular: 'Movie', source: 'TMDB', aspect: 'portrait' },
  tv: { label: 'TV Shows', singular: 'TV Show', source: 'TMDB', aspect: 'portrait' },
  book: { label: 'Books', singular: 'Book', source: 'Open Library', aspect: 'portrait' },
  comic: { label: 'Comics', singular: 'Comic Series', source: 'Comic Vine', aspect: 'portrait' },
  game: { label: 'Video Games', singular: 'Video Game', source: 'Wikidata', aspect: 'portrait' },
  music: { label: 'Music', singular: 'Album', source: 'MusicBrainz', aspect: 'square' },
};

export const PLATFORM_SUGGESTIONS: Record<MediaType, { physical: string[]; digital: string[] }> = {
  movie: {
    physical: ['4K Blu-ray', 'Blu-ray', 'DVD', 'Steelbook 4K'],
    digital: ['Apple TV', 'Movies Anywhere', 'Prime Video', 'Plex'],
  },
  tv: {
    physical: ['Blu-ray Box Set', '4K Blu-ray', 'DVD'],
    digital: ['Apple TV', 'Prime Video', 'Vudu / Fandango'],
  },
  book: {
    physical: ['Hardcover', 'Trade Paperback', 'Mass Market', 'Box Set'],
    digital: ['Kindle', 'Kobo', 'Calibre EPUB', 'Audible', 'Apple Books'],
  },
  comic: {
    physical: [
      'Single Issues (Floppies)',
      'Trade Paperback (TPB)',
      'Hardcover',
      'Omnibus',
      'Compendium',
      'Deluxe Edition',
    ],
    digital: [
      'Kindle / ComiXology',
      'Marvel Unlimited',
      'DC Universe Infinite',
      'CBZ / CBR',
      'Apple Books',
      'Hoopla',
    ],
  },
  game: {
    physical: ['Nintendo Switch', 'PS5', 'PS4', 'Xbox Series X', 'N64', 'SNES', '3DS'],
    digital: ['Steam', 'Nintendo eShop', 'PlayStation Store', 'GOG', 'Epic Games', 'Xbox Digital'],
  },
  music: {
    physical: ['Vinyl LP', 'CD', 'Cassette'],
    digital: ['Local MP3', 'FLAC Library', 'Bandcamp', 'Apple Music (Purchased)'],
  },
};

const DIGITAL_ONLY_GAME_PLATFORM_RE =
  /^(pc|windows|microsoft windows|mac ?os( x)?|os x|linux|mobile|ios|ipados|android|browser|web|web browser)$/i;

const PC_PLATFORM_RE =
  /\b(pc|windows|mac ?os|os x|linux|chrome ?os|steam|gog|epic)\b/i;
const NINTENDO_PLATFORM_RE =
  /\b(nintendo|switch|3ds|ds|wii|game ?cube|n64|snes|nes|game ?boy|gba|gbc)\b/i;
const PLAYSTATION_PLATFORM_RE =
  /\b(playstation|ps[1-5x]|psp|vita)\b/i;
const XBOX_PLATFORM_RE = /\bxbox\b/i;

/** Returns deduplicated physical console/format options from a game's metadata platforms. */
export function getPhysicalGamePlatforms(platforms: string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of platforms) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key) || DIGITAL_ONLY_GAME_PLATFORM_RE.test(trimmed)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

/**
 * Returns digital storefronts from PLATFORM_SUGGESTIONS.game.digital that match
 * a game's known platforms, falling back to the full list when nothing matches.
 */
export function getDigitalGameStorefronts(platforms: string[]): string[] {
  const matched = new Set<string>();
  for (const raw of platforms) {
    const p = raw.trim();
    if (!p) continue;
    if (PC_PLATFORM_RE.test(p)) {
      matched.add('Steam');
      matched.add('GOG');
      matched.add('Epic Games');
    }
    if (NINTENDO_PLATFORM_RE.test(p)) {
      matched.add('Nintendo eShop');
    }
    if (PLAYSTATION_PLATFORM_RE.test(p)) {
      matched.add('PlayStation Store');
    }
    if (XBOX_PLATFORM_RE.test(p)) {
      matched.add('Xbox Digital');
    }
  }
  if (matched.size === 0) {
    return [...PLATFORM_SUGGESTIONS.game.digital];
  }
  return PLATFORM_SUGGESTIONS.game.digital.filter((storefront) => matched.has(storefront));
}

export function getOwnershipSummary(title: Title): 'physical' | 'digital' | 'both' | 'none' {
  const hasPhysical = title.holdings.some((h) => h.kind === 'physical');
  const hasDigital = title.holdings.some((h) => h.kind === 'digital');
  if (hasPhysical && hasDigital) return 'both';
  if (hasPhysical) return 'physical';
  if (hasDigital) return 'digital';
  return 'none';
}

export function getCombinedOwnedSeasons(title: Title): number[] {
  if (title.mediaType !== 'tv') return [];
  const set = new Set<number>();
  for (const h of title.holdings) {
    for (const s of h.ownedSeasons ?? []) {
      set.add(s);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function formatSeasonRanges(seasons: number[]): string {
  if (seasons.length === 0) return 'No seasons';
  const sorted = [...seasons].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `S${start}` : `S${start}–S${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `S${start}` : `S${start}–S${end}`);
  return ranges.join(', ');
}

export function parseIssueRange(input: string): number[] {
  const set = new Set<number>();
  const parts = input.split(',');
  for (const rawPart of parts) {
    const part = rawPart.trim().replace(/^#/, '');
    if (!part) continue;
    const rangeMatch = part.match(/^(\d+)\s*[–-]\s*#?(\d+)$/);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (Number.isInteger(a) && Number.isInteger(b) && a > 0 && b > 0) {
        const start = Math.min(a, b);
        const end = Math.max(a, b);
        // Guard against accidental huge ranges freezing the UI
        if (end - start <= 2000) {
          for (let i = start; i <= end; i++) set.add(i);
        }
      }
      continue;
    }
    const singleMatch = part.match(/^(\d+)$/);
    if (singleMatch) {
      const n = Number(singleMatch[1]);
      if (Number.isInteger(n) && n > 0) set.add(n);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function formatIssueRanges(issues: number[]): string {
  if (issues.length === 0) return 'No issues';
  const sorted = Array.from(new Set(issues)).sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `#${start}` : `#${start}–#${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `#${start}` : `#${start}–#${end}`);
  return ranges.join(', ');
}

export function getCombinedOwnedIssues(title: Title): number[] {
  if (title.mediaType !== 'comic') return [];
  const set = new Set<number>();
  for (const h of title.holdings) {
    for (const issue of h.ownedIssues ?? []) {
      set.add(issue);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function getRunCoverage(
  ownedIssues: number[],
  run: ComicRun,
): { owned: number; total?: number } {
  const uniqueOwned = new Set(ownedIssues);
  if (run.startIssue === undefined && run.endIssue === undefined) {
    return { owned: uniqueOwned.size };
  }
  const start = run.startIssue ?? 1;
  const end = run.endIssue;
  let owned = 0;
  for (const issue of uniqueOwned) {
    if (issue >= start && (end === undefined || issue <= end)) {
      owned++;
    }
  }
  const total =
    run.startIssue !== undefined && run.endIssue !== undefined && run.endIssue >= run.startIssue
      ? run.endIssue - run.startIssue + 1
      : undefined;
  return { owned, total };
}
