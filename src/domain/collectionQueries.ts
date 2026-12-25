import { normalizeInvertedArticle } from './metadata';
import {
  MEDIA_TYPE_META,
  getOwnershipSummary,
  type List,
  type MatchStatus,
  type MediaType,
  type Title,
} from './types';

function compareNamesAlphabetically(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
}

export function sortNamesAlphabetically(names: string[]): string[] {
  return [...names].sort(compareNamesAlphabetically);
}

export function sortListsAlphabetically(lists: List[]): List[] {
  return [...lists].sort((a, b) => compareNamesAlphabetically(a.name, b.name));
}

export type ActiveNav =
  | { kind: 'home' }
  | { kind: 'all' }
  | { kind: 'media'; mediaType: MediaType }
  | { kind: 'list'; listId: string }
  | { kind: 'shelf'; shelfName: string };

export function isSameNav(a: ActiveNav, b: ActiveNav): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'media' && b.kind === 'media') return a.mediaType === b.mediaType;
  if (a.kind === 'list' && b.kind === 'list') return a.listId === b.listId;
  if (a.kind === 'shelf' && b.kind === 'shelf') return a.shelfName === b.shelfName;
  return true;
}

export type OwnershipFilter = 'all' | 'physical' | 'digital' | 'both';
export type MatchFilter = 'all' | MatchStatus | 'needs_attention';

export const SORT_FIELDS = ['default', 'title', 'year', 'creator', 'type', 'match'] as const;
export type SortField = (typeof SORT_FIELDS)[number];

export const SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export interface SortPreference {
  field: SortField;
  direction: SortDirection;
}

export const DEFAULT_SORT: SortPreference = {
  field: 'title',
  direction: 'asc',
};

export interface CollectionFilterOptions {
  ownershipFilter: OwnershipFilter;
  platformFilter: string;
  matchFilter: MatchFilter;
  searchQuery: string;
}

export function getTitlePrimaryCreator(title: Title): string {
  const m = title.metadata;
  switch (m.mediaType) {
    case 'movie':
      return m.director;
    case 'tv':
      return m.creator;
    case 'book':
      return m.authors.join(', ');
    case 'comic':
      return m.writers.length > 0 ? m.writers.join(', ') : m.publisher;
    case 'game':
      return m.developer;
    case 'music':
      return m.artist;
  }
}

export function scopeTitlesByNav(titles: Title[], nav: ActiveNav): Title[] {
  if (nav.kind === 'media') {
    return titles.filter((t) => t.mediaType === nav.mediaType);
  }
  if (nav.kind === 'list') {
    return titles.filter((t) => t.listIds.includes(nav.listId));
  }
  if (nav.kind === 'shelf') {
    return titles.filter((t) =>
      t.holdings.some((h) => h.kind === 'physical' && h.shelf === nav.shelfName),
    );
  }
  return titles;
}

export function collectPlatformOptions(titles: Title[]): string[] {
  const set = new Set<string>();
  for (const t of titles) {
    for (const h of t.holdings) set.add(h.platformOrFormat);
    if (t.metadata.mediaType === 'game') {
      for (const p of t.metadata.platforms) set.add(p);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function filterTitles(titles: Title[], filters: CollectionFilterOptions): Title[] {
  const { ownershipFilter, platformFilter, matchFilter, searchQuery } = filters;
  const q = searchQuery.trim().toLowerCase();

  return titles.filter((t) => {
    if (ownershipFilter !== 'all' && getOwnershipSummary(t) !== ownershipFilter) {
      return false;
    }
    if (platformFilter !== 'all') {
      const holdingHit = t.holdings.some((h) => h.platformOrFormat === platformFilter);
      const gamePlatformHit =
        t.metadata.mediaType === 'game' && t.metadata.platforms.includes(platformFilter);
      if (!holdingHit && !gamePlatformHit) return false;
    }
    if (matchFilter === 'needs_attention' && t.match.status === 'matched') {
      return false;
    }
    if (
      matchFilter !== 'all' &&
      matchFilter !== 'needs_attention' &&
      t.match.status !== matchFilter
    ) {
      return false;
    }
    if (q) {
      const haystack = [
        t.title,
        getTitlePrimaryCreator(t),
        t.year ? String(t.year) : '',
        ...t.holdings.map((h) => h.platformOrFormat),
        ...t.metadata.genres,
        ...(t.metadata.mediaType === 'game' ? t.metadata.platforms : []),
        ...(t.metadata.mediaType === 'movie' || t.metadata.mediaType === 'tv'
          ? t.metadata.cast
          : []),
        ...(t.metadata.mediaType === 'comic'
          ? [
              t.metadata.publisher,
              t.metadata.imprint ?? '',
              ...t.metadata.writers,
              ...t.metadata.artists,
              ...t.metadata.runs.flatMap((r) => [r.label, ...r.writers, ...r.artists]),
            ]
          : []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function normalizeTitleForSort(title: string): string {
  return normalizeInvertedArticle(title).replace(/^(?:the|an?)\s+/i, '');
}

const MATCH_STATUS_ORDER: Record<MatchStatus, number> = {
  matched: 0,
  needs_review: 1,
  unmatched: 2,
};

function compareByTitle(a: Title, b: Title): number {
  const byNormalized = normalizeTitleForSort(a.title).localeCompare(
    normalizeTitleForSort(b.title),
    undefined,
    { sensitivity: 'base' },
  );
  if (byNormalized !== 0) return byNormalized;
  return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
}

export function sortTitles(titles: Title[], sort: SortPreference): Title[] {
  const copy = [...titles];
  if (sort.field === 'default') {
    return sort.direction === 'desc' ? copy.reverse() : copy;
  }
  const dir = sort.direction === 'desc' ? -1 : 1;
  if (sort.field === 'title') {
    return copy.sort((a, b) => compareByTitle(a, b) * dir);
  }
  if (sort.field === 'year') {
    return copy.sort((a, b) => {
      const aMissing = a.year === undefined || Number.isNaN(a.year);
      const bMissing = b.year === undefined || Number.isNaN(b.year);
      if (aMissing && bMissing) return compareByTitle(a, b);
      if (aMissing) return 1;
      if (bMissing) return -1;
      const diff = (a.year! - b.year!) * dir;
      return diff !== 0 ? diff : compareByTitle(a, b);
    });
  }
  if (sort.field === 'creator') {
    return copy.sort((a, b) => {
      const diff =
        getTitlePrimaryCreator(a).localeCompare(getTitlePrimaryCreator(b), undefined, {
          sensitivity: 'base',
        }) * dir;
      return diff !== 0 ? diff : compareByTitle(a, b);
    });
  }
  if (sort.field === 'type') {
    return copy.sort((a, b) => {
      const diff =
        MEDIA_TYPE_META[a.mediaType].singular.localeCompare(
          MEDIA_TYPE_META[b.mediaType].singular,
          undefined,
          { sensitivity: 'base' },
        ) * dir;
      return diff !== 0 ? diff : compareByTitle(a, b);
    });
  }
  if (sort.field === 'match') {
    return copy.sort((a, b) => {
      const diff = (MATCH_STATUS_ORDER[a.match.status] - MATCH_STATUS_ORDER[b.match.status]) * dir;
      return diff !== 0 ? diff : compareByTitle(a, b);
    });
  }
  return copy;
}
