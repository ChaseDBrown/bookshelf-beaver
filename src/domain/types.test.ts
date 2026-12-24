import { describe, expect, it } from 'vitest';
import {
  formatIssueRanges,
  formatSeasonRanges,
  getCombinedOwnedIssues,
  getCombinedOwnedSeasons,
  getDigitalGameStorefronts,
  getOwnershipSummary,
  getPhysicalGamePlatforms,
  getRunCoverage,
  parseIssueRange,
  PLATFORM_SUGGESTIONS,
  type Holding,
  type Title,
} from './types';

function makeTitle(overrides: Partial<Title> = {}): Title {
  return {
    id: 't-1',
    mediaType: 'movie',
    title: 'Sample Title',
    coverGradient: 'linear-gradient(#000, #111)',
    coverAccent: '#fff',
    coverMonogram: 'ST',
    match: { status: 'unmatched' },
    holdings: [],
    listIds: [],
    metadata: {
      mediaType: 'movie',
      director: 'Director',
      cast: [],
      genres: [],
      synopsis: '',
    },
    addedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeHolding(overrides: Partial<Holding> = {}): Holding {
  return {
    id: 'h-1',
    kind: 'physical',
    platformOrFormat: 'Blu-ray',
    ...overrides,
  };
}

describe('getOwnershipSummary', () => {
  it('returns "none" when a title has no holdings', () => {
    expect(getOwnershipSummary(makeTitle({ holdings: [] }))).toBe('none');
  });

  it('returns "physical" when all holdings are physical', () => {
    const title = makeTitle({
      holdings: [
        makeHolding({ id: 'h-1', kind: 'physical', platformOrFormat: 'Blu-ray' }),
        makeHolding({ id: 'h-2', kind: 'physical', platformOrFormat: 'DVD' }),
      ],
    });
    expect(getOwnershipSummary(title)).toBe('physical');
  });

  it('returns "digital" when all holdings are digital', () => {
    const title = makeTitle({
      holdings: [
        makeHolding({ id: 'h-1', kind: 'digital', platformOrFormat: 'Apple TV' }),
        makeHolding({ id: 'h-2', kind: 'digital', platformOrFormat: 'Prime Video' }),
      ],
    });
    expect(getOwnershipSummary(title)).toBe('digital');
  });

  it('returns "both" when a title has both physical and digital holdings', () => {
    const title = makeTitle({
      holdings: [
        makeHolding({ id: 'h-1', kind: 'physical', platformOrFormat: '4K Blu-ray' }),
        makeHolding({ id: 'h-2', kind: 'digital', platformOrFormat: 'Apple TV' }),
      ],
    });
    expect(getOwnershipSummary(title)).toBe('both');
  });
});

describe('getCombinedOwnedSeasons', () => {
  it('returns an empty array for non-TV titles', () => {
    const movie = makeTitle({
      mediaType: 'movie',
      holdings: [makeHolding({ ownedSeasons: [1, 2] })],
    });
    expect(getCombinedOwnedSeasons(movie)).toEqual([]);
  });

  it('returns an empty array for TV titles with no ownedSeasons', () => {
    const show = makeTitle({
      mediaType: 'tv',
      holdings: [makeHolding({ id: 'h-1' })],
    });
    expect(getCombinedOwnedSeasons(show)).toEqual([]);
  });

  it('deduplicates and sorts seasons across multiple holdings', () => {
    const show = makeTitle({
      mediaType: 'tv',
      holdings: [
        makeHolding({ id: 'h-1', kind: 'physical', ownedSeasons: [3, 1, 2] }),
        makeHolding({ id: 'h-2', kind: 'digital', ownedSeasons: [5, 2] }),
        makeHolding({ id: 'h-3', kind: 'digital' }),
      ],
    });
    expect(getCombinedOwnedSeasons(show)).toEqual([1, 2, 3, 5]);
  });
});

describe('formatSeasonRanges', () => {
  it('returns "No seasons" for an empty array', () => {
    expect(formatSeasonRanges([])).toBe('No seasons');
  });

  it('formats a single season', () => {
    expect(formatSeasonRanges([1])).toBe('S1');
  });

  it('formats a contiguous range using an en-dash', () => {
    expect(formatSeasonRanges([1, 2, 3, 4])).toBe('S1–S4');
  });

  it('formats mixed ranges and standalone seasons', () => {
    expect(formatSeasonRanges([1, 2, 4, 6, 7, 8])).toBe('S1–S2, S4, S6–S8');
  });

  it('sorts unsorted input without mutating it', () => {
    const input = [5, 1, 3, 2];
    expect(formatSeasonRanges(input)).toBe('S1–S3, S5');
    expect(input).toEqual([5, 1, 3, 2]);
  });
});

describe('parseIssueRange', () => {
  it('parses single issues, hyphen/en-dash ranges, and # prefixes', () => {
    expect(parseIssueRange('1-4, #6, 9–11, 2')).toEqual([1, 2, 3, 4, 6, 9, 10, 11]);
  });

  it('handles reversed ranges and ignores invalid tokens', () => {
    expect(parseIssueRange('5-3, abc, 0, -2, , 10')).toEqual([3, 4, 5, 10]);
  });

  it('returns an empty array for blank input', () => {
    expect(parseIssueRange('   ')).toEqual([]);
  });
});

describe('formatIssueRanges', () => {
  it('returns "No issues" for an empty array', () => {
    expect(formatIssueRanges([])).toBe('No issues');
  });

  it('formats mixed ranges and deduplicates unsorted input', () => {
    expect(formatIssueRanges([12, 1, 2, 3, 2, 6, 10, 11])).toBe('#1–#3, #6, #10–#12');
  });
});

describe('getCombinedOwnedIssues', () => {
  it('returns an empty array for non-comic titles', () => {
    const movie = makeTitle({
      mediaType: 'movie',
      holdings: [makeHolding({ ownedIssues: [1, 2] })],
    });
    expect(getCombinedOwnedIssues(movie)).toEqual([]);
  });

  it('deduplicates overlapping issues across multiple Holdings', () => {
    const comic = makeTitle({
      mediaType: 'comic',
      holdings: [
        makeHolding({ id: 'h-1', kind: 'physical', ownedIssues: [1, 2, 3, 4, 5, 6] }),
        makeHolding({ id: 'h-2', kind: 'physical', ownedIssues: [4, 5, 6, 7, 8] }),
        makeHolding({ id: 'h-3', kind: 'digital' }),
      ],
    });
    expect(getCombinedOwnedIssues(comic)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('getRunCoverage', () => {
  it('computes owned and total issues within a bounded run', () => {
    expect(
      getRunCoverage([1, 2, 3, 10, 11, 55], {
        label: 'Snyder & Capullo',
        writers: ['Scott Snyder'],
        artists: ['Greg Capullo'],
        startIssue: 1,
        endIssue: 51,
      }),
    ).toEqual({ owned: 5, total: 51 });
  });

  it('computes owned count without total for ongoing runs', () => {
    expect(
      getRunCoverage([1, 2, 5, 6], {
        label: 'Vaughan & Staples',
        writers: ['Brian K. Vaughan'],
        artists: ['Fiona Staples'],
        startIssue: 1,
      }),
    ).toEqual({ owned: 4, total: undefined });
  });
});

describe('getPhysicalGamePlatforms', () => {
  it('filters out digital-only platforms and deduplicates case-insensitively', () => {
    expect(
      getPhysicalGamePlatforms([
        'PC',
        'Nintendo Switch',
        'PS5',
        'Microsoft Windows',
        'macOS',
        'Linux',
        'iOS',
        'Android',
        'Mobile',
        'web browser',
        'nintendo switch',
        'Xbox Series X',
        '  ',
      ]),
    ).toEqual(['Nintendo Switch', 'PS5', 'Xbox Series X']);
  });

  it('returns an empty array when all platforms are digital-only', () => {
    expect(getPhysicalGamePlatforms(['PC', 'iOS', 'Android'])).toEqual([]);
  });
});

describe('getDigitalGameStorefronts', () => {
  it('maps platforms to matching digital storefronts in canonical order', () => {
    expect(getDigitalGameStorefronts(['Nintendo Switch', 'PS5'])).toEqual([
      'Nintendo eShop',
      'PlayStation Store',
    ]);
    expect(getDigitalGameStorefronts(['Microsoft Windows', 'Xbox Series X'])).toEqual([
      'Steam',
      'GOG',
      'Epic Games',
      'Xbox Digital',
    ]);
  });

  it('falls back to the full digital storefront list when nothing matches', () => {
    expect(getDigitalGameStorefronts([])).toEqual(PLATFORM_SUGGESTIONS.game.digital);
    expect(getDigitalGameStorefronts(['iOS', 'Android'])).toEqual(
      PLATFORM_SUGGESTIONS.game.digital,
    );
  });
});
