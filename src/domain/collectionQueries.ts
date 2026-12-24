import { getOwnershipSummary, type MatchStatus, type MediaType, type Title } from './types';

export type ActiveNav =
  | { kind: 'home' }
  | { kind: 'all' }
  | { kind: 'media'; mediaType: MediaType }
  | { kind: 'list'; listId: string }
  | { kind: 'shelf'; shelfName: string };

export type OwnershipFilter = 'all' | 'physical' | 'digital' | 'both';
export type MatchFilter = 'all' | MatchStatus | 'needs_attention';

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
