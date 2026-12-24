import { describe, expect, it } from 'vitest';
import type { Holding, MediaType, MetadataCandidate } from './types';
import {
  applyCandidateToTitle,
  assembleTitle,
  buildDefaultMetadata,
  buildMatchInfo,
  buildMonogram,
  coverStyleForMediaType,
  expandAllSeasonsHoldings,
  toggleHoldingSeason,
} from './title';

const ALL_MEDIA_TYPES: MediaType[] = ['movie', 'tv', 'book', 'comic', 'game', 'music'];

function makeHolding(overrides: Partial<Holding> = {}): Holding {
  return {
    id: 'h-1',
    kind: 'physical',
    platformOrFormat: 'Blu-ray',
    ...overrides,
  };
}

function makeCandidate(overrides: Partial<MetadataCandidate> = {}): MetadataCandidate {
  return {
    externalId: 'tmdb-movie-42',
    source: 'TMDB',
    mediaType: 'movie',
    title: 'Candidate Title',
    year: 2022,
    confidence: 0.92,
    subtitle: 'TMDB Movie · 2022',
    coverGradient: 'linear-gradient(#111, #222)',
    coverAccent: '#abcdef',
    coverMonogram: 'CT',
    metadata: {
      mediaType: 'movie',
      director: 'Jane Doe',
      cast: ['Actor A'],
      genres: ['Sci-Fi'],
      synopsis: 'A great film.',
    },
    ...overrides,
  };
}

describe('buildMonogram', () => {
  it('takes the first letters of up to two words uppercased', () => {
    expect(buildMonogram('Blade Runner 2049')).toBe('BR');
    expect(buildMonogram('dune')).toBe('D');
    expect(buildMonogram('  the   matrix ')).toBe('TM');
  });

  it('falls back to "TT" for empty or whitespace-only titles', () => {
    expect(buildMonogram('')).toBe('TT');
    expect(buildMonogram('   ')).toBe('TT');
  });
});

describe('coverStyleForMediaType', () => {
  it('returns gradient and accent for all six media types', () => {
    for (const mediaType of ALL_MEDIA_TYPES) {
      const style = coverStyleForMediaType(mediaType);
      expect(style.coverGradient).toContain('linear-gradient');
      expect(style.coverAccent).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe('buildDefaultMetadata', () => {
  it('builds valid default metadata for movie', () => {
    expect(buildDefaultMetadata('movie')).toEqual({
      mediaType: 'movie',
      director: 'Unknown',
      cast: [],
      genres: [],
      synopsis: '',
    });
    expect(
      buildDefaultMetadata('movie', {
        creator: 'Denis Villeneuve',
        rating: 8.5,
        synopsis: 'Desert planet.',
      }),
    ).toEqual({
      mediaType: 'movie',
      director: 'Denis Villeneuve',
      cast: [],
      genres: [],
      rating: 8.5,
      synopsis: 'Desert planet.',
    });
  });

  it('builds valid default metadata for tv and computes totalSeasons as max(ownedSeasons, 1)', () => {
    expect(buildDefaultMetadata('tv')).toEqual({
      mediaType: 'tv',
      creator: 'Unknown',
      cast: [],
      totalSeasons: 1,
      status: 'Unknown',
      genres: [],
      synopsis: '',
    });
    expect(buildDefaultMetadata('tv', { ownedSeasons: [] })).toMatchObject({
      totalSeasons: 1,
    });
    expect(buildDefaultMetadata('tv', { ownedSeasons: [0] })).toMatchObject({
      totalSeasons: 1,
    });
    expect(buildDefaultMetadata('tv', { ownedSeasons: [2] })).toMatchObject({
      totalSeasons: 2,
    });
    expect(buildDefaultMetadata('tv', { ownedSeasons: [1, 4, 2] })).toMatchObject({
      totalSeasons: 4,
    });
    expect(buildDefaultMetadata('tv', { totalSeasons: 6 })).toMatchObject({
      totalSeasons: 6,
    });
  });

  it('builds valid default metadata for book', () => {
    expect(buildDefaultMetadata('book')).toEqual({
      mediaType: 'book',
      authors: ['Unknown'],
      publisher: 'Unknown',
      genres: [],
      synopsis: '',
    });
    expect(
      buildDefaultMetadata('book', {
        creator: 'Frank Herbert',
        publisher: 'Chilton Books',
        isbn: '978-0441172719',
        pageCount: 412,
      }),
    ).toEqual({
      mediaType: 'book',
      authors: ['Frank Herbert'],
      publisher: 'Chilton Books',
      isbn: '978-0441172719',
      pageCount: 412,
      genres: [],
      synopsis: '',
    });
  });

  it('builds valid default metadata for comic', () => {
    expect(buildDefaultMetadata('comic')).toEqual({
      mediaType: 'comic',
      publisher: 'Unknown',
      writers: ['Unknown'],
      artists: [],
      runs: [],
      status: 'Unknown',
      genres: [],
      synopsis: '',
    });
    expect(
      buildDefaultMetadata('comic', {
        publisher: 'DC Comics',
        imprint: 'Vertigo',
        volume: 2,
        writers: ['Neil Gaiman'],
        artists: ['Sam Kieth'],
        totalIssues: 75,
        comicStatus: 'Ended',
      }),
    ).toEqual({
      mediaType: 'comic',
      publisher: 'DC Comics',
      imprint: 'Vertigo',
      volume: 2,
      writers: ['Neil Gaiman'],
      artists: ['Sam Kieth'],
      runs: [],
      totalIssues: 75,
      status: 'Ended',
      genres: [],
      synopsis: '',
    });
  });

  it('builds valid default metadata for game', () => {
    expect(buildDefaultMetadata('game')).toEqual({
      mediaType: 'game',
      developer: 'Unknown',
      publisher: 'Unknown',
      platforms: [],
      genres: [],
      synopsis: '',
    });
    expect(
      buildDefaultMetadata('game', {
        creator: 'FromSoftware',
        platforms: ['PS5', 'PC'],
      }),
    ).toEqual({
      mediaType: 'game',
      developer: 'FromSoftware',
      publisher: 'Unknown',
      platforms: ['PS5', 'PC'],
      genres: [],
      synopsis: '',
    });
  });

  it('builds valid default metadata for music (Album)', () => {
    expect(buildDefaultMetadata('music')).toEqual({
      mediaType: 'music',
      artist: 'Unknown',
      label: 'Unknown',
      genres: [],
      tracklist: [],
    });
    expect(
      buildDefaultMetadata('music', {
        creator: 'Daft Punk',
        tracklist: [{ trackNumber: 1, title: 'One More Time', duration: '5:20' }],
      }),
    ).toEqual({
      mediaType: 'music',
      artist: 'Daft Punk',
      label: 'Unknown',
      genres: [],
      tracklist: [{ trackNumber: 1, title: 'One More Time', duration: '5:20' }],
    });
  });
});

describe('buildMatchInfo', () => {
  it('returns unmatched when no candidate is provided', () => {
    expect(buildMatchInfo()).toEqual({ status: 'unmatched' });
  });

  it('returns matched when candidate is provided without threshold', () => {
    const candidate = makeCandidate({ confidence: 0.7 });
    expect(buildMatchInfo(candidate, { now: '2026-01-01T00:00:00.000Z' })).toEqual({
      status: 'matched',
      source: 'TMDB',
      externalId: 'tmdb-movie-42',
      confidence: 0.7,
      matchedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('applies confidenceThreshold when provided', () => {
    const now = '2026-01-01T00:00:00.000Z';
    expect(
      buildMatchInfo(makeCandidate({ confidence: 0.85 }), {
        now,
        confidenceThreshold: 0.85,
      }).status,
    ).toBe('matched');
    expect(
      buildMatchInfo(makeCandidate({ confidence: 0.84 }), {
        now,
        confidenceThreshold: 0.85,
      }).status,
    ).toBe('needs_review');
  });

  it('stores reviewReasons and sourceRow on needs_review, sourceRow on unmatched, and omits both on matched', () => {
    const now = '2026-01-01T00:00:00.000Z';
    const sourceRow = {
      title: 'Dune',
      year: 1984,
      platformOrFormat: 'Blu-ray',
      rawSource: 'Dune,1984,Blu-ray',
    };

    expect(buildMatchInfo(undefined, { sourceRow })).toEqual({
      status: 'unmatched',
      sourceRow,
    });

    expect(
      buildMatchInfo(makeCandidate({ confidence: 0.99 }), {
        now,
        confidenceThreshold: 0.85,
        sourceRow,
      }),
    ).toEqual({
      status: 'matched',
      source: 'TMDB',
      externalId: 'tmdb-movie-42',
      confidence: 0.99,
      matchedAt: now,
    });

    expect(
      buildMatchInfo(makeCandidate({ confidence: 0.99 }), {
        now,
        confidenceThreshold: 0.85,
        reviewReasons: ['year_mismatch'],
        sourceRow,
      }),
    ).toEqual({
      status: 'needs_review',
      source: 'TMDB',
      externalId: 'tmdb-movie-42',
      confidence: 0.99,
      matchedAt: now,
      reviewReasons: ['year_mismatch'],
      sourceRow,
    });
  });
});

describe('assembleTitle', () => {
  it('assembles an unmatched Title using domain defaults and "TT" monogram fallback', () => {
    const holding = makeHolding({ platformOrFormat: 'Switch', ownedSeasons: [1, 3] });
    const title = assembleTitle({
      id: 'title-1',
      mediaType: 'tv',
      title: '   ',
      year: 2023,
      holdings: [holding],
      metadataHints: { ownedSeasons: [1, 3] },
      addedAt: '2026-01-01T00:00:00.000Z',
    });

    const style = coverStyleForMediaType('tv');
    expect(title).toEqual({
      id: 'title-1',
      mediaType: 'tv',
      title: '',
      year: 2023,
      coverGradient: style.coverGradient,
      coverAccent: style.coverAccent,
      coverMonogram: 'TT',
      match: { status: 'unmatched' },
      holdings: [holding],
      listIds: [],
      metadata: {
        mediaType: 'tv',
        creator: 'Unknown',
        cast: [],
        totalSeasons: 3,
        status: 'Unknown',
        genres: [],
        synopsis: '',
      },
      addedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('assembles a matched Title from a MetadataCandidate', () => {
    const holding = makeHolding();
    const candidate = makeCandidate();
    const title = assembleTitle({
      id: 'title-2',
      mediaType: 'movie',
      title: 'Fallback Name',
      year: 2000,
      candidate,
      holdings: [holding],
      addedAt: '2026-01-02T00:00:00.000Z',
    });

    expect(title).toEqual({
      id: 'title-2',
      mediaType: 'movie',
      title: 'Candidate Title',
      year: 2022,
      coverGradient: candidate.coverGradient,
      coverAccent: candidate.coverAccent,
      coverMonogram: 'CT',
      match: {
        status: 'matched',
        source: 'TMDB',
        externalId: 'tmdb-movie-42',
        confidence: 0.92,
        matchedAt: '2026-01-02T00:00:00.000Z',
      },
      holdings: [holding],
      listIds: [],
      metadata: candidate.metadata,
      addedAt: '2026-01-02T00:00:00.000Z',
    });
  });
});

describe('TV allSeasons helpers', () => {
  it('expandAllSeasonsHoldings expands only holdings with allSeasons: true', () => {
    const holdings = [
      makeHolding({ id: 'h-all', allSeasons: true }),
      makeHolding({ id: 'h-partial', ownedSeasons: [1, 2] }),
    ];

    expect(expandAllSeasonsHoldings(holdings, 5)).toEqual([
      makeHolding({ id: 'h-all', allSeasons: true, ownedSeasons: [1, 2, 3, 4, 5] }),
      makeHolding({ id: 'h-partial', ownedSeasons: [1, 2] }),
    ]);

    expect(expandAllSeasonsHoldings(holdings, 0)).toEqual(holdings);
    expect(expandAllSeasonsHoldings(holdings, undefined)).toEqual(holdings);
  });

  it('applyCandidateToTitle expands allSeasons holdings when applying a TV match with totalSeasons > 0', () => {
    const unmatchedTv = assembleTitle({
      id: 'tv-1',
      mediaType: 'tv',
      title: 'The Wire',
      holdings: [
        makeHolding({ id: 'h-1', platformOrFormat: 'Blu-ray Box Set', allSeasons: true }),
        makeHolding({ id: 'h-2', platformOrFormat: 'Apple TV', ownedSeasons: [1] }),
      ],
      addedAt: '2026-01-01T00:00:00.000Z',
    });

    const candidate = makeCandidate({
      externalId: 'tmdb-tv-1438',
      mediaType: 'tv',
      title: 'The Wire',
      year: 2002,
      metadata: {
        mediaType: 'tv',
        creator: 'David Simon',
        cast: ['Dominic West'],
        totalSeasons: 5,
        status: 'Ended',
        genres: ['Crime', 'Drama'],
        synopsis: 'Baltimore.',
      },
    });

    const updated = applyCandidateToTitle(unmatchedTv, candidate, '2026-02-01T00:00:00.000Z');
    expect(updated.match.status).toBe('matched');
    expect(updated.metadata).toEqual(candidate.metadata);
    expect(updated.holdings[0].ownedSeasons).toEqual([1, 2, 3, 4, 5]);
    expect(updated.holdings[0].allSeasons).toBe(true);
    expect(updated.holdings[1].ownedSeasons).toEqual([1]);
    expect(updated.holdings[1].allSeasons).toBeUndefined();
  });

  it('toggleHoldingSeason toggles an individual season and clears allSeasons', () => {
    const holding = makeHolding({
      id: 'h-all',
      allSeasons: true,
      ownedSeasons: [1, 2, 3],
    });

    const removed = toggleHoldingSeason(holding, 2);
    expect(removed.ownedSeasons).toEqual([1, 3]);
    expect(removed.allSeasons).toBeUndefined();
    expect('allSeasons' in removed).toBe(false);

    const added = toggleHoldingSeason(removed, 4);
    expect(added.ownedSeasons).toEqual([1, 3, 4]);
    expect('allSeasons' in added).toBe(false);
  });
});
