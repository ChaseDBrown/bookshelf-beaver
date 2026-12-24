import { describe, expect, it } from 'vitest';
import {
  formatSeasonRanges,
  getCombinedOwnedSeasons,
  getOwnershipSummary,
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
