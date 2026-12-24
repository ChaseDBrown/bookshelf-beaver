import type {
  ComicMetadata,
  ComicRun,
  Holding,
  ImportSourceSnapshot,
  MatchInfo,
  MatchReviewReason,
  MediaMetadata,
  MediaType,
  MetadataCandidate,
  Title,
  Track,
  TvMetadata,
} from './types';

const COVER_STYLES: Record<MediaType, { coverGradient: string; coverAccent: string }> = {
  movie: {
    coverGradient: 'linear-gradient(155deg, #3c5d73 0%, #1f2e3b 60%, #10161d 100%)',
    coverAccent: '#bfe0f5',
  },
  tv: {
    coverGradient: 'linear-gradient(155deg, #4b4668 0%, #262238 60%, #12101c 100%)',
    coverAccent: '#d6cef7',
  },
  book: {
    coverGradient: 'linear-gradient(155deg, #6d5540 0%, #3d2e21 60%, #1f1710 100%)',
    coverAccent: '#f2dcc4',
  },
  comic: {
    coverGradient: 'linear-gradient(155deg, #7a4236 0%, #40211c 60%, #1d0f0d 100%)',
    coverAccent: '#f5ccb8',
  },
  game: {
    coverGradient: 'linear-gradient(155deg, #335c54 0%, #1a332e 60%, #0d1a17 100%)',
    coverAccent: '#bce8dc',
  },
  music: {
    coverGradient: 'linear-gradient(155deg, #6c4356 0%, #3a202c 60%, #1d1016 100%)',
    coverAccent: '#f3cadc',
  },
};

export function coverStyleForMediaType(mediaType: MediaType): {
  coverGradient: string;
  coverAccent: string;
} {
  return COVER_STYLES[mediaType];
}

export function buildMonogram(title: string): string {
  return (
    title
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'TT'
  );
}

export interface DefaultMetadataHints {
  creator?: string;
  authors?: string[];
  publisher?: string;
  isbn?: string;
  pageCount?: number;
  imprint?: string;
  volume?: number;
  writers?: string[];
  artists?: string[];
  runs?: ComicRun[];
  totalIssues?: number;
  comicStatus?: ComicMetadata['status'];
  platforms?: string[];
  ownedSeasons?: number[];
  totalSeasons?: number;
  status?: TvMetadata['status'];
  label?: string;
  genres?: string[];
  rating?: number;
  synopsis?: string;
  tracklist?: Track[];
  cast?: string[];
}

function computeTotalSeasons(ownedSeasons?: number[]): number {
  if (!ownedSeasons || ownedSeasons.length === 0) return 1;
  return Math.max(1, ...ownedSeasons);
}

export function buildDefaultMetadata(
  mediaType: MediaType,
  hints: DefaultMetadataHints = {},
): MediaMetadata {
  const creator = hints.creator?.trim() || 'Unknown';
  const genres = hints.genres ?? [];
  const ratingField = hints.rating !== undefined ? { rating: hints.rating } : {};

  switch (mediaType) {
    case 'movie':
      return {
        mediaType: 'movie',
        director: creator,
        cast: hints.cast ?? [],
        genres,
        ...ratingField,
        synopsis: hints.synopsis ?? '',
      };
    case 'tv':
      return {
        mediaType: 'tv',
        creator,
        cast: hints.cast ?? [],
        totalSeasons:
          hints.totalSeasons !== undefined
            ? Math.max(hints.totalSeasons, 1)
            : computeTotalSeasons(hints.ownedSeasons),
        status: hints.status ?? 'Unknown',
        genres,
        ...ratingField,
        synopsis: hints.synopsis ?? '',
      };
    case 'book':
      return {
        mediaType: 'book',
        authors: hints.authors && hints.authors.length > 0 ? hints.authors : [creator],
        publisher: hints.publisher?.trim() || 'Unknown',
        ...(hints.isbn ? { isbn: hints.isbn } : {}),
        ...(hints.pageCount !== undefined ? { pageCount: hints.pageCount } : {}),
        genres,
        ...ratingField,
        synopsis: hints.synopsis ?? '',
      };
    case 'comic': {
      const writers =
        hints.writers && hints.writers.length > 0 ? hints.writers : [creator];
      const artists = hints.artists?.filter(Boolean) ?? [];
      return {
        mediaType: 'comic',
        publisher: hints.publisher?.trim() || 'Unknown',
        ...(hints.imprint?.trim() ? { imprint: hints.imprint.trim() } : {}),
        ...(hints.volume !== undefined ? { volume: hints.volume } : {}),
        writers,
        artists,
        runs: hints.runs ?? [],
        ...(hints.totalIssues !== undefined ? { totalIssues: hints.totalIssues } : {}),
        status: hints.comicStatus ?? 'Unknown',
        genres,
        ...ratingField,
        synopsis: hints.synopsis ?? '',
      };
    }
    case 'game':
      return {
        mediaType: 'game',
        developer: creator,
        publisher: hints.publisher?.trim() || 'Unknown',
        platforms: hints.platforms?.filter(Boolean) ?? [],
        genres,
        ...ratingField,
        synopsis: hints.synopsis ?? '',
      };
    case 'music':
      return {
        mediaType: 'music',
        artist: creator,
        label: hints.label?.trim() || 'Unknown',
        genres,
        tracklist: hints.tracklist ?? [],
        ...ratingField,
        ...(hints.synopsis !== undefined ? { synopsis: hints.synopsis } : {}),
      };
  }
}

export function buildMatchInfo(
  candidate?: MetadataCandidate,
  options?: {
    now?: string;
    confidenceThreshold?: number;
    reviewReasons?: MatchReviewReason[];
    sourceRow?: ImportSourceSnapshot;
  },
): MatchInfo {
  if (!candidate) {
    return {
      status: 'unmatched',
      ...(options?.sourceRow ? { sourceRow: options.sourceRow } : {}),
    };
  }
  const threshold = options?.confidenceThreshold;
  const reasons: MatchReviewReason[] = options?.reviewReasons
    ? [...options.reviewReasons]
    : [];
  if (
    threshold !== undefined &&
    candidate.confidence < threshold &&
    !reasons.includes('low_confidence')
  ) {
    reasons.push('low_confidence');
  }
  const status = reasons.length > 0 ? 'needs_review' : 'matched';

  return {
    status,
    source: candidate.source,
    externalId: candidate.externalId,
    confidence: candidate.confidence,
    matchedAt: options?.now ?? new Date().toISOString(),
    ...(status === 'needs_review' ? { reviewReasons: reasons } : {}),
    ...(status === 'needs_review' && options?.sourceRow
      ? { sourceRow: options.sourceRow }
      : {}),
  };
}

export interface AssembleTitleInput {
  id: string;
  mediaType: MediaType;
  title: string;
  year?: number;
  holdings: Holding[];
  listIds?: string[];
  candidate?: MetadataCandidate;
  metadataHints?: DefaultMetadataHints;
  confidenceThreshold?: number;
  reviewReasons?: MatchReviewReason[];
  sourceRow?: ImportSourceSnapshot;
  addedAt?: string;
}

export function assembleTitle(input: AssembleTitleInput): Title {
  const { candidate } = input;
  const title = (candidate?.title ?? input.title).trim();
  const year = candidate?.year ?? input.year;
  const defaultStyle = coverStyleForMediaType(input.mediaType);
  const now = input.addedAt ?? new Date().toISOString();

  return {
    id: input.id,
    mediaType: input.mediaType,
    title,
    year,
    coverGradient: candidate?.coverGradient ?? defaultStyle.coverGradient,
    coverAccent: candidate?.coverAccent ?? defaultStyle.coverAccent,
    coverMonogram: candidate?.coverMonogram ?? buildMonogram(title),
    coverImageUrl: candidate?.coverImageUrl,
    match: buildMatchInfo(candidate, {
      now,
      confidenceThreshold: input.confidenceThreshold,
      reviewReasons: input.reviewReasons,
      sourceRow: input.sourceRow,
    }),
    holdings: input.holdings,
    listIds: input.listIds ?? [],
    metadata:
      candidate?.metadata ?? buildDefaultMetadata(input.mediaType, input.metadataHints),
    addedAt: now,
  };
}

export function expandAllSeasonsHoldings(
  holdings: Holding[],
  totalSeasons?: number,
): Holding[] {
  if (!totalSeasons || totalSeasons <= 0) return holdings;
  const all = Array.from({ length: totalSeasons }, (_, i) => i + 1);
  return holdings.map((h) => (h.allSeasons ? { ...h, ownedSeasons: [...all] } : h));
}

export function applyCandidateToTitle(
  title: Title,
  candidate: MetadataCandidate,
  now?: string,
): Title {
  const holdings =
    candidate.metadata.mediaType === 'tv'
      ? expandAllSeasonsHoldings(title.holdings, candidate.metadata.totalSeasons)
      : title.holdings;

  return {
    ...title,
    title: candidate.title,
    year: candidate.year ?? title.year,
    coverGradient: candidate.coverGradient,
    coverAccent: candidate.coverAccent,
    coverMonogram: candidate.coverMonogram,
    coverImageUrl: candidate.coverImageUrl,
    metadata: candidate.metadata,
    holdings,
    match: buildMatchInfo(candidate, { now }),
  };
}

export function toggleHoldingSeason(holding: Holding, season: number): Holding {
  const current = holding.ownedSeasons ?? [];
  const exists = current.includes(season);
  const ownedSeasons = exists
    ? current.filter((s) => s !== season)
    : [...current, season].sort((a, b) => a - b);
  const { allSeasons: _cleared, ...rest } = holding;
  return { ...rest, ownedSeasons };
}
