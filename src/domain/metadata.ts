import type {
  MediaType,
  MetadataCandidate,
  MetadataSourceName,
} from './types';
import { MEDIA_TYPE_META } from './types';

export type MetadataSearchMode = 'live' | 'fallback';

export interface MetadataSearchResponse {
  source: MetadataSourceName;
  mode: MetadataSearchMode;
  notice?: string;
  candidates: MetadataCandidate[];
}

export interface MetadataProviderStatus {
  source: MetadataSourceName;
  mediaTypes: MediaType[];
  configured: boolean;
  requiresApiKey: boolean;
  notice?: string;
}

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

export function scoreMatch(
  query: string,
  candidate: Pick<MetadataCandidate, 'title' | 'subtitle' | 'confidence'>,
): number {
  const q = query.trim().toLowerCase();
  if (!q) return candidate.confidence;
  const title = candidate.title.toLowerCase();
  const subtitle = candidate.subtitle.toLowerCase();
  if (title === q) return 0.99;
  if (title.includes(q)) return 0.94;
  if (q.includes(title)) return 0.9;
  if (subtitle.includes(q)) return 0.82;
  const qTokens = q.split(/\s+/).filter(Boolean);
  const hits = qTokens.filter((t) => title.includes(t) || subtitle.includes(t)).length;
  if (hits > 0) return Math.min(0.89, 0.5 + (hits / qTokens.length) * 0.4);
  return 0;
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
