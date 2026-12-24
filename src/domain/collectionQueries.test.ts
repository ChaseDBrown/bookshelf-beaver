import { describe, expect, it } from 'vitest';
import {
  collectPlatformOptions,
  filterTitles,
  getTitlePrimaryCreator,
  scopeTitlesByNav,
} from './collectionQueries';
import type { Title } from './types';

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
});
