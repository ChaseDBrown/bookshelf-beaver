import { describe, expect, it } from 'vitest';
import { MOCK_METADATA_CATALOG } from '../data/seed';
import {
  buildSearchQueryVariants,
  evaluateAutoMatch,
  findBestMatch,
  normalizeForMatch,
  normalizeInvertedArticle,
} from './metadata';

describe('metadata matching helpers', () => {
  it('findBestMatch respects mediaType and 0.7 threshold', () => {
    expect(findBestMatch(MOCK_METADATA_CATALOG, 'Elden Ring', 'game')?.confidence).toBe(0.99);
    expect(findBestMatch(MOCK_METADATA_CATALOG, 'Elden Ring', 'movie')).toBeUndefined();
    expect(findBestMatch(MOCK_METADATA_CATALOG, 'No Such Movie Anywhere', 'movie')).toBeUndefined();
  });

  it('normalizeInvertedArticle moves trailing English articles to the front and preserves casing', () => {
    expect(normalizeInvertedArticle('Matrix, The')).toBe('The Matrix');
    expect(normalizeInvertedArticle('matrix, the')).toBe('the matrix');
    expect(normalizeInvertedArticle('Lord of the Rings, The: The Two Towers')).toBe(
      'The Lord of the Rings: The Two Towers',
    );
    expect(normalizeInvertedArticle('Thing, The (1982)')).toBe('The Thing (1982)');
    expect(normalizeInvertedArticle('Matrix, The - Special Edition')).toBe(
      'The Matrix - Special Edition',
    );
    expect(normalizeInvertedArticle('Good, the Bad and the Ugly, The')).toBe(
      'The Good, the Bad and the Ugly',
    );
    expect(normalizeInvertedArticle('Day in the Life, A')).toBe('A Day in the Life');
    expect(normalizeInvertedArticle('American Werewolf, An')).toBe('An American Werewolf');
    expect(normalizeInvertedArticle('Planes, Trains and Automobiles')).toBe(
      'Planes, Trains and Automobiles',
    );
    expect(normalizeInvertedArticle('Foo, The: Bar, A')).toBe('The Foo: Bar, A');
    expect(normalizeInvertedArticle('Foo, A Bar')).toBe('Foo, A Bar');
  });

  it('normalizeForMatch equates "&"/"and", spaced dashes/colons, and inverted articles', () => {
    expect(normalizeForMatch('The Matrix: Reloaded!')).toBe('matrix reloaded');
    expect(normalizeForMatch('Matrix, The')).toBe('matrix');
    expect(normalizeForMatch('The Matrix')).toBe('matrix');
    expect(normalizeForMatch('Fast & Furious')).toBe(normalizeForMatch('Fast and Furious'));
    expect(normalizeForMatch('Star Wars - A New Hope')).toBe(
      normalizeForMatch('Star Wars: A New Hope'),
    );
    expect(normalizeForMatch('Star Wars – A New Hope')).toBe(
      normalizeForMatch('Star Wars: A New Hope'),
    );
    expect(normalizeForMatch('Spider-Man')).toBe('spider man');
  });

  it('buildSearchQueryVariants normalizes inverted articles and caps alternates at 2', () => {
    expect(buildSearchQueryVariants('Matrix, The')).toEqual(['The Matrix']);
    expect(buildSearchQueryVariants('Fast & Furious')).toEqual([
      'Fast & Furious',
      'Fast and Furious',
    ]);
    expect(buildSearchQueryVariants('Fast and Furious')).toEqual([
      'Fast and Furious',
      'Fast & Furious',
    ]);
    expect(buildSearchQueryVariants('Star Wars - A New Hope')).toEqual([
      'Star Wars - A New Hope',
      'Star Wars: A New Hope',
    ]);
    expect(buildSearchQueryVariants('Spider-Man')).toEqual(['Spider-Man']);
    expect(buildSearchQueryVariants('Good & Evil - The Beginning')).toEqual([
      'Good & Evil - The Beginning',
      'Good and Evil - The Beginning',
      'Good & Evil: The Beginning',
    ]);
  });

  it('evaluateAutoMatch normalizes leading articles and punctuation for exact matches', () => {
    const result = evaluateAutoMatch(
      'Arrival',
      [
        {
          ...MOCK_METADATA_CATALOG.find((c) => c.mediaType === 'movie')!,
          title: 'The Arrival!',
          year: 2016,
          confidence: 0.99,
        },
      ],
      { year: 2016 },
    );
    expect(result.reviewReasons).toEqual([]);
  });

  it('evaluateAutoMatch flags year mismatch (> 1 year), substring matches, and unresolved close ties', () => {
    const base = MOCK_METADATA_CATALOG.find((c) => c.mediaType === 'movie')!;
    const dune1984 = { ...base, externalId: 'd1', title: 'Dune', year: 1984, confidence: 0.99 };
    const dune2021 = { ...base, externalId: 'd2', title: 'Dune', year: 2021, confidence: 0.99 };

    // Year breaks the tie cleanly
    const resolved = evaluateAutoMatch('Dune', [dune1984, dune2021], { year: 2021 });
    expect(resolved.candidate?.externalId).toBe('d2');
    expect(resolved.reviewReasons).toEqual([]);

    // Missing year leaves tie unresolved
    const tied = evaluateAutoMatch('Dune', [dune1984, dune2021]);
    expect(tied.reviewReasons).toContain('ambiguous_match');

    // Year mismatch > 1 year flags year_mismatch
    const mismatched = evaluateAutoMatch('Dune', [dune2021], { year: 1984 });
    expect(mismatched.reviewReasons).toContain('year_mismatch');

    // True substring flags substring_match
    const sub = evaluateAutoMatch(
      'Dune',
      [{ ...dune2021, title: 'Dune: Part Two', confidence: 0.94 }],
      { year: 2021 },
    );
    expect(sub.reviewReasons).toContain('substring_match');
  });
});
