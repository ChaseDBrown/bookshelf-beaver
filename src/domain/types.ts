export type MediaType = 'movie' | 'tv' | 'book' | 'game' | 'music';

export type HoldingKind = 'physical' | 'digital';

export type MatchStatus = 'matched' | 'needs_review' | 'unmatched';

export type MetadataSourceName =
  | 'TMDB'
  | 'Open Library'
  | 'IGDB'
  | 'MusicBrainz';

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

export type MediaMetadata =
  | MovieMetadata
  | TvMetadata
  | BookMetadata
  | GameMetadata
  | MusicMetadata;

export interface MatchInfo {
  status: MatchStatus;
  source?: MetadataSourceName;
  externalId?: string;
  confidence?: number;
  matchedAt?: string;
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
  metadata: MediaMetadata;
}

export type ImportSourceKind =
  | 'movies_tv_csv'
  | 'books_csv'
  | 'calibre_library'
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
}

export const MEDIA_TYPE_META: Record<
  MediaType,
  { label: string; singular: string; source: MetadataSourceName; aspect: 'portrait' | 'square' }
> = {
  movie: { label: 'Movies', singular: 'Movie', source: 'TMDB', aspect: 'portrait' },
  tv: { label: 'TV Shows', singular: 'TV Show', source: 'TMDB', aspect: 'portrait' },
  book: { label: 'Books', singular: 'Book', source: 'Open Library', aspect: 'portrait' },
  game: { label: 'Video Games', singular: 'Video Game', source: 'IGDB', aspect: 'portrait' },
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
  game: {
    physical: ['Nintendo Switch', 'PS5', 'PS4', 'Xbox Series X', 'N64', 'SNES', '3DS'],
    digital: ['Steam', 'Nintendo eShop', 'PlayStation Store', 'GOG', 'Epic Games', 'Xbox Digital'],
  },
  music: {
    physical: ['Vinyl LP', 'CD', 'Cassette'],
    digital: ['Local MP3', 'FLAC Library', 'Bandcamp', 'Apple Music (Purchased)'],
  },
};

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
