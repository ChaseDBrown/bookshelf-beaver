import { MOCK_METADATA_CATALOG } from '../data/seed';
import type { MediaType, MetadataCandidate, MetadataSourceName } from '../domain/types';
import { MEDIA_TYPE_META } from '../domain/types';

function scoreMatch(query: string, candidate: MetadataCandidate): number {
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

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Simulated Metadata Source adapter (TMDB, Open Library, IGDB, MusicBrainz).
 * Swap with backend API proxy calls when moving past the interactive prototype.
 */
export const MetadataSourceService = {
  getSourceForMediaType(mediaType: MediaType): MetadataSourceName {
    return MEDIA_TYPE_META[mediaType].source;
  },

  async search(query: string, mediaType?: MediaType): Promise<MetadataCandidate[]> {
    await delay(220);
    const pool = mediaType
      ? MOCK_METADATA_CATALOG.filter((c) => c.mediaType === mediaType)
      : MOCK_METADATA_CATALOG;

    if (!query.trim()) {
      return pool;
    }

    const scored = pool
      .map((candidate) => ({
        candidate,
        score: scoreMatch(query, candidate),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => ({
        ...entry.candidate,
        confidence: entry.score,
      }));

    // If user typed something outside our curated catalog, return realistic fallback results
    if (scored.length === 0 && mediaType) {
      const source = MEDIA_TYPE_META[mediaType].source;
      const clean = query.trim();
      const mono = clean
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('') || 'TT';
      return [
        {
          externalId: `${source.toLowerCase().replace(/\s+/g, '-')}-sim-1`,
          source,
          mediaType,
          title: clean,
          year: 2024,
          confidence: 0.91,
          subtitle: `Simulated ${source} match`,
          coverGradient: 'linear-gradient(155deg, #3c5d73 0%, #1f2e3b 60%, #10161d 100%)',
          coverAccent: '#bfe0f5',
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
