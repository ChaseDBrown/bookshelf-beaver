import { describe, expect, it } from 'vitest';
import {
  collectPlatformOptions,
  filterTitles,
  getTitlePrimaryCreator,
  isSameNav,
  scopeTitlesByNav,
  sortListsAlphabetically,
  sortNamesAlphabetically,
  sortTitles,
} from './collectionQueries';
import type { List, Title } from './types';

const movie: Title = {
  id: 'm1',
  mediaType: 'movie',
  title: 'Arrival',
  year: 2016,
  coverGradient: '',
  coverAccent: '',
  coverMonogram: 'AR',
  match: { status: 'matched', source: 'TMDB' },
  holdings: [
    { id: 'h1', kind: 'physical', platformOrFormat: '4K Blu-ray', shelf: 'Living Room' },
    { id: 'h2', kind: 'digital', platformOrFormat: 'Apple TV' },
  ],
  listIds: ['list-fav'],
  metadata: {
    mediaType: 'movie',
    director: 'Denis Villeneuve',
    cast: ['Amy Adams', 'Jeremy Renner'],
    genres: ['Sci-Fi', 'Drama'],
    synopsis: 'First contact.',
  },
  addedAt: '2025-01-01',
};

const tv: Title = {
  id: 't1',
  mediaType: 'tv',
  title: 'Andor',
  year: 2022,
  coverGradient: '',
  coverAccent: '',
  coverMonogram: 'AN',
  match: { status: 'needs_review', source: 'TMDB' },
  holdings: [
    {
      id: 'h3',
      kind: 'digital',
      platformOrFormat: 'Apple TV',
      shelf: 'Living Room', // intentionally ignored for digital holdings when scoping by Shelf
      ownedSeasons: [1],
    },
  ],
  listIds: ['list-next'],
  metadata: {
    mediaType: 'tv',
    creator: 'Tony Gilroy',
    cast: ['Diego Luna', 'Stellan Skarsgard'],
    totalSeasons: 2,
    status: 'Returning Series',
    genres: ['Sci-Fi', 'Thriller'],
    synopsis: 'Rebellion begins.',
  },
  addedAt: '2025-01-02',
};

const game: Title = {
  id: 'g1',
  mediaType: 'game',
  title: 'Hades',
  year: 2020,
  coverGradient: '',
  coverAccent: '',
  coverMonogram: 'HA',
  match: { status: 'unmatched' },
  holdings: [{ id: 'h4', kind: 'digital', platformOrFormat: 'Steam' }],
  listIds: ['list-fav'],
  metadata: {
    mediaType: 'game',
    developer: 'Supergiant Games',
    publisher: 'Supergiant Games',
    platforms: ['Steam', 'Nintendo Switch', 'PS5'],
    genres: ['Roguelike', 'Action'],
    synopsis: 'Escape the underworld.',
  },
  addedAt: '2025-01-03',
};

const book: Title = {
  id: 'b1',
  mediaType: 'book',
  title: 'Dune',
  year: 1965,
  coverGradient: '',
  coverAccent: '',
  coverMonogram: 'DU',
  match: { status: 'matched', source: 'Open Library' },
  holdings: [{ id: 'h5', kind: 'physical', platformOrFormat: 'Hardcover', shelf: 'Bedroom' }],
  listIds: [],
  metadata: {
    mediaType: 'book',
    authors: ['Frank Herbert'],
    publisher: 'Chilton Books',
    genres: ['Sci-Fi'],
    synopsis: 'Arrakis.',
  },
  addedAt: '2025-01-04',
};

const album: Title = {
  id: 'mu1',
  mediaType: 'music',
  title: 'Kind of Blue',
  year: 1959,
  coverGradient: '',
  coverAccent: '',
  coverMonogram: 'KB',
  match: { status: 'matched', source: 'MusicBrainz' },
  holdings: [{ id: 'h6', kind: 'physical', platformOrFormat: 'Vinyl LP', shelf: 'Living Room' }],
  listIds: ['list-fav'],
  metadata: {
    mediaType: 'music',
    artist: 'Miles Davis',
    label: 'Columbia',
    genres: ['Jazz'],
    tracklist: [],
  },
  addedAt: '2025-01-05',
};

const comic: Title = {
  id: 'c1',
  mediaType: 'comic',
  title: 'Daredevil',
  year: 1964,
  coverGradient: '',
  coverAccent: '',
  coverMonogram: 'DD',
  match: { status: 'matched', source: 'Comic Vine' },
  holdings: [
    {
      id: 'h7',
      kind: 'physical',
      platformOrFormat: 'Omnibus',
      shelf: 'Living Room',
      ownedIssues: [168, 169, 170],
    },
  ],
  listIds: ['list-fav'],
  metadata: {
    mediaType: 'comic',
    publisher: 'Marvel Comics',
    imprint: 'Marvel Knights',
    volume: 1,
    writers: ['Frank Miller'],
    artists: ['Klaus Janson'],
    runs: [
      {
        label: 'Born Again',
        writers: ['Frank Miller'],
        artists: ['David Mazzucchelli'],
        startIssue: 227,
        endIssue: 233,
      },
    ],
    status: 'Ended',
    genres: ['Noir'],
    synopsis: 'Hell’s Kitchen.',
  },
  addedAt: '2025-01-06',
};

const titles = [movie, tv, game, book, album, comic];

const defaultFilters = {
  ownershipFilter: 'all' as const,
  platformFilter: 'all',
  matchFilter: 'all' as const,
  searchQuery: '',
};

describe('collectionQueries', () => {
  it('returns the primary creator for each media type', () => {
    expect(getTitlePrimaryCreator(movie)).toBe('Denis Villeneuve');
    expect(getTitlePrimaryCreator(tv)).toBe('Tony Gilroy');
    expect(getTitlePrimaryCreator(book)).toBe('Frank Herbert');
    expect(getTitlePrimaryCreator(comic)).toBe('Frank Miller');
    expect(getTitlePrimaryCreator(game)).toBe('Supergiant Games');
    expect(getTitlePrimaryCreator(album)).toBe('Miles Davis');
  });

  describe('scopeTitlesByNav', () => {
    it('returns all titles for home and all navigation', () => {
      expect(scopeTitlesByNav(titles, { kind: 'home' })).toEqual(titles);
      expect(scopeTitlesByNav(titles, { kind: 'all' })).toEqual(titles);
    });

    it('scopes by media type', () => {
      expect(scopeTitlesByNav(titles, { kind: 'media', mediaType: 'game' })).toEqual([game]);
      expect(scopeTitlesByNav(titles, { kind: 'media', mediaType: 'music' })).toEqual([album]);
      expect(scopeTitlesByNav(titles, { kind: 'media', mediaType: 'comic' })).toEqual([comic]);
    });

    it('scopes by list membership', () => {
      expect(scopeTitlesByNav(titles, { kind: 'list', listId: 'list-fav' })).toEqual([
        movie,
        game,
        album,
        comic,
      ]);
      expect(scopeTitlesByNav(titles, { kind: 'list', listId: 'missing' })).toEqual([]);
    });

    it('scopes by Shelf using physical Holdings only', () => {
      expect(scopeTitlesByNav(titles, { kind: 'shelf', shelfName: 'Living Room' })).toEqual([
        movie,
        album,
        comic,
      ]);
      expect(scopeTitlesByNav(titles, { kind: 'shelf', shelfName: 'Bedroom' })).toEqual([book]);
    });
  });

  describe('collectPlatformOptions', () => {
    it('aggregates unique holding formats and game platforms sorted alphabetically', () => {
      expect(collectPlatformOptions(titles)).toEqual([
        '4K Blu-ray',
        'Apple TV',
        'Hardcover',
        'Nintendo Switch',
        'Omnibus',
        'PS5',
        'Steam',
        'Vinyl LP',
      ]);
    });
  });

  describe('filterTitles', () => {
    it('filters by ownership summary', () => {
      expect(filterTitles(titles, { ...defaultFilters, ownershipFilter: 'both' })).toEqual([movie]);
      expect(filterTitles(titles, { ...defaultFilters, ownershipFilter: 'physical' })).toEqual([
        book,
        album,
        comic,
      ]);
      expect(filterTitles(titles, { ...defaultFilters, ownershipFilter: 'digital' })).toEqual([
        tv,
        game,
      ]);
    });

    it('matches platform filter against Holdings and known video game platforms', () => {
      expect(filterTitles(titles, { ...defaultFilters, platformFilter: 'Nintendo Switch' })).toEqual([
        game,
      ]);
      expect(filterTitles(titles, { ...defaultFilters, platformFilter: 'Apple TV' })).toEqual([
        movie,
        tv,
      ]);
      expect(filterTitles(titles, { ...defaultFilters, platformFilter: 'Hardcover' })).toEqual([
        book,
      ]);
    });

    it('filters by Match status including needs_attention', () => {
      expect(filterTitles(titles, { ...defaultFilters, matchFilter: 'needs_attention' })).toEqual([
        tv,
        game,
      ]);
      expect(filterTitles(titles, { ...defaultFilters, matchFilter: 'needs_review' })).toEqual([tv]);
      expect(filterTitles(titles, { ...defaultFilters, matchFilter: 'unmatched' })).toEqual([game]);
      expect(filterTitles(titles, { ...defaultFilters, matchFilter: 'matched' })).toEqual([
        movie,
        book,
        album,
        comic,
      ]);
    });

    it('searches across titles, creators, years, formats, genres, game platforms, cast, and comic runs', () => {
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: 'amy adams' })).toEqual([movie]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: 'stellan' })).toEqual([tv]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: '  SWITCH ' })).toEqual([game]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: '1965' })).toEqual([book]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: 'miles davis' })).toEqual([
        album,
      ]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: 'jazz' })).toEqual([album]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: 'born again' })).toEqual([
        comic,
      ]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: 'mazzucchelli' })).toEqual([
        comic,
      ]);
      expect(filterTitles(titles, { ...defaultFilters, searchQuery: 'marvel knights' })).toEqual([
        comic,
      ]);
    });

    it('combines multiple filters together', () => {
      expect(
        filterTitles(titles, {
          ownershipFilter: 'digital',
          platformFilter: 'all',
          matchFilter: 'needs_attention',
          searchQuery: 'switch',
        }),
      ).toEqual([game]);
    });
  });

  describe('sortTitles', () => {
    it('preserves stored order for default ascending and reverses for descending without mutating input', () => {
      const input = [movie, tv, game, book];
      const asc = sortTitles(input, { field: 'default', direction: 'asc' });
      const desc = sortTitles(input, { field: 'default', direction: 'desc' });

      expect(asc.map((t) => t.id)).toEqual(['m1', 't1', 'g1', 'b1']);
      expect(desc.map((t) => t.id)).toEqual(['b1', 'g1', 't1', 'm1']);
      expect(asc).not.toBe(input);
      expect(input.map((t) => t.id)).toEqual(['m1', 't1', 'g1', 'b1']);
    });

    it('sorts by title case-insensitively ignoring leading articles (The, A, An)', () => {
      const aTitle: Title = { ...movie, id: 'art-a', title: 'A Beautiful Mind' };
      const theTitle: Title = { ...movie, id: 'art-the', title: 'The Matrix' };
      const anTitle: Title = { ...movie, id: 'art-an', title: 'An American Werewolf' };
      const lowerTitle: Title = { ...movie, id: 'art-lower', title: 'dune' };
      const plainTitle: Title = { ...movie, id: 'art-plain', title: 'Arrival' };
      const input = [theTitle, plainTitle, lowerTitle, anTitle, aTitle];

      expect(
        sortTitles(input, { field: 'title', direction: 'asc' }).map((t) => t.id),
      ).toEqual(['art-an', 'art-plain', 'art-a', 'art-lower', 'art-the']);

      expect(
        sortTitles(input, { field: 'title', direction: 'desc' }).map((t) => t.id),
      ).toEqual(['art-the', 'art-lower', 'art-a', 'art-plain', 'art-an']);
    });

    it('tie-breaks titles with identical stripped names by full title', () => {
      const withThe: Title = { ...movie, id: 't-the', title: 'The Thing' };
      const bare: Title = { ...movie, id: 't-bare', title: 'Thing' };

      expect(
        sortTitles([bare, withThe], { field: 'title', direction: 'asc' }).map((t) => t.id),
      ).toEqual(['t-the', 't-bare']);
    });

    it('sorts inverted trailing articles alongside leading articles', () => {
      const inverted: Title = { ...movie, id: 'inv-matrix', title: 'Matrix, The' };
      const arrival: Title = { ...movie, id: 'inv-arrival', title: 'Arrival' };
      const zodiac: Title = { ...movie, id: 'inv-zodiac', title: 'Zodiac' };

      expect(
        sortTitles([zodiac, inverted, arrival], { field: 'title', direction: 'asc' }).map(
          (t) => t.id,
        ),
      ).toEqual(['inv-arrival', 'inv-matrix', 'inv-zodiac']);
    });

    it('sorts by year with missing years always at the end regardless of direction', () => {
      const noYearB: Title = { ...movie, id: 'ny-b', title: 'Zodiac', year: undefined };
      const noYearA: Title = { ...movie, id: 'ny-a', title: 'Alpha', year: undefined };
      const y1965: Title = { ...book, id: 'y-1965', title: 'Dune', year: 1965 };
      const y2016: Title = { ...movie, id: 'y-2016', title: 'Arrival', year: 2016 };
      const y2016b: Title = { ...movie, id: 'y-2016b', title: 'Baby Driver', year: 2016 };
      const input = [noYearB, y2016b, y1965, noYearA, y2016];

      expect(
        sortTitles(input, { field: 'year', direction: 'asc' }).map((t) => t.id),
      ).toEqual(['y-1965', 'y-2016', 'y-2016b', 'ny-a', 'ny-b']);

      expect(
        sortTitles(input, { field: 'year', direction: 'desc' }).map((t) => t.id),
      ).toEqual(['y-2016', 'y-2016b', 'y-1965', 'ny-a', 'ny-b']);
    });

    it('sorts by creator, type, and match status with title tie-breaking', () => {
      const anotherFrank: Title = {
        ...book,
        id: 'b2',
        title: 'Children of Dune',
      };
      const creatorInput = [game, book, anotherFrank, movie];
      // Creators: Denis Villeneuve, Frank Herbert (Children of Dune, Dune), Supergiant Games
      expect(
        sortTitles(creatorInput, { field: 'creator', direction: 'asc' }).map((t) => t.id),
      ).toEqual(['m1', 'b2', 'b1', 'g1']);
      expect(
        sortTitles(creatorInput, { field: 'creator', direction: 'desc' }).map((t) => t.id),
      ).toEqual(['g1', 'b2', 'b1', 'm1']);

      // Types by singular label: Album, Book, Comic Series, Movie, TV Show, Video Game
      expect(
        sortTitles(titles, { field: 'type', direction: 'asc' }).map((t) => t.mediaType),
      ).toEqual(['music', 'book', 'comic', 'movie', 'tv', 'game']);
      expect(
        sortTitles(titles, { field: 'type', direction: 'desc' }).map((t) => t.mediaType),
      ).toEqual(['game', 'tv', 'movie', 'comic', 'book', 'music']);

      // Match status rank: matched -> needs_review -> unmatched (tie-break by title)
      expect(
        sortTitles(titles, { field: 'match', direction: 'asc' }).map((t) => t.id),
      ).toEqual(['m1', 'c1', 'b1', 'mu1', 't1', 'g1']);
      expect(
        sortTitles(titles, { field: 'match', direction: 'desc' }).map((t) => t.id),
      ).toEqual(['g1', 't1', 'm1', 'c1', 'b1', 'mu1']);
    });
  });

  describe('isSameNav', () => {
    it('returns true only when both nav targets represent the same section', () => {
      expect(isSameNav({ kind: 'home' }, { kind: 'home' })).toBe(true);
      expect(isSameNav({ kind: 'all' }, { kind: 'all' })).toBe(true);
      expect(isSameNav({ kind: 'home' }, { kind: 'all' })).toBe(false);
      expect(
        isSameNav({ kind: 'media', mediaType: 'movie' }, { kind: 'media', mediaType: 'movie' }),
      ).toBe(true);
      expect(
        isSameNav({ kind: 'media', mediaType: 'movie' }, { kind: 'media', mediaType: 'tv' }),
      ).toBe(false);
      expect(
        isSameNav({ kind: 'list', listId: 'list-1' }, { kind: 'list', listId: 'list-1' }),
      ).toBe(true);
      expect(
        isSameNav({ kind: 'list', listId: 'list-1' }, { kind: 'list', listId: 'list-2' }),
      ).toBe(false);
      expect(
        isSameNav({ kind: 'shelf', shelfName: 'A' }, { kind: 'shelf', shelfName: 'A' }),
      ).toBe(true);
      expect(
        isSameNav({ kind: 'shelf', shelfName: 'A' }, { kind: 'shelf', shelfName: 'B' }),
      ).toBe(false);
    });
  });

  describe('sortNamesAlphabetically', () => {
    it('sorts case-insensitively with natural numeric order and keeps leading articles', () => {
      const input = ['Shelf 10', 'the Attic', 'Shelf 2', 'bedroom', 'Alpha'];
      expect(sortNamesAlphabetically(input)).toEqual([
        'Alpha',
        'bedroom',
        'Shelf 2',
        'Shelf 10',
        'the Attic',
      ]);
      // Does not mutate input
      expect(input[0]).toBe('Shelf 10');
    });
  });

  describe('sortListsAlphabetically', () => {
    it('sorts lists by name case-insensitively with natural numeric order', () => {
      const input: List[] = [
        { id: '1', name: 'Watchlist 10', color: '#000' },
        { id: '2', name: 'the Classics', color: '#000' },
        { id: '3', name: 'Favorites', color: '#000' },
        { id: '4', name: 'Watchlist 2', color: '#000' },
      ];
      expect(sortListsAlphabetically(input).map((l) => l.name)).toEqual([
        'Favorites',
        'the Classics',
        'Watchlist 2',
        'Watchlist 10',
      ]);
      // Does not mutate input
      expect(input[0].id).toBe('1');
    });
  });
});
