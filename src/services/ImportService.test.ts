import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_LISTS, SEED_TITLES } from '../data/seed';
import {
  LIST_COLORS,
  getCombinedOwnedSeasons,
  type ImportDraftRow,
  type ImportSourceKind,
} from '../domain/types';
import { IMPORT_SOURCE_PRESETS, ImportService } from './ImportService';
import { SettingsService } from './SettingsService';
import { createMemoryStorage } from './testStorage';

describe('ImportService', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
  describe('IMPORT_SOURCE_PRESETS', () => {
    it('defines presets for all 8 import source kinds', () => {
      const kinds = IMPORT_SOURCE_PRESETS.map((p) => p.kind).sort();
      expect(kinds).toEqual([
        'books_csv',
        'calibre_library',
        'cbz_folder',
        'comics_csv',
        'games_csv',
        'movies_csv',
        'mp3_folder',
        'tv_csv',
      ]);
    });

    it('includes digital_source in both Movies CSV and TV Shows CSV sample headers, and seasons only in TV Shows CSV', () => {
      const moviesPreset = IMPORT_SOURCE_PRESETS.find((p) => p.kind === 'movies_csv');
      const tvPreset = IMPORT_SOURCE_PRESETS.find((p) => p.kind === 'tv_csv');
      expect(moviesPreset?.sampleCsvHeader).toContain('digital_source');
      expect(moviesPreset?.sampleCsvHeader).not.toContain('seasons');
      expect(tvPreset?.sampleCsvHeader).toContain('digital_source');
      expect(tvPreset?.sampleCsvHeader).toContain('seasons');
    });
  });

  describe('parseCsvText', () => {
    it('returns an empty array for empty or header-only CSV', () => {
      expect(ImportService.parseCsvText('movies_csv', '', [])).toEqual([]);
      expect(
        ImportService.parseCsvText('tv_csv', 'title,year,kind,format,seasons', []),
      ).toEqual([]);
    });

    it('parses quoted fields with commas and escaped quotes', () => {
      const csv = [
        'title,author,year,kind,format,notes',
        '"The ""Annotated"", Complete Guide",Jane Doe,2021,physical,Hardcover,"Shelf A, Row 2"',
      ].join('\r\n');

      const rows = ImportService.parseCsvText('books_csv', csv, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].title).toBe('The "Annotated", Complete Guide');
      expect(rows[0].creatorHint).toBe('Jane Doe');
      expect(rows[0].year).toBe(2021);
      expect(rows[0].holdingKind).toBe('physical');
      expect(rows[0].platformOrFormat).toBe('Hardcover');
      expect(rows[0].notes).toBe('Shelf A, Row 2');
    });

    it('supports column aliases for title, media, release, ownership, console, artist, and comment', () => {
      const csv = [
        'game,release,ownership,console,comment',
        'Hollow Knight,2017,digital,Nintendo eShop,Indie classic',
      ].join('\n');

      const rows = ImportService.parseCsvText('games_csv', csv, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].mediaType).toBe('game');
      expect(rows[0].title).toBe('Hollow Knight');
      expect(rows[0].year).toBe(2017);
      expect(rows[0].holdingKind).toBe('digital');
      expect(rows[0].platformOrFormat).toBe('Nintendo eShop');
      expect(rows[0].notes).toBe('Indie classic');
      expect(rows[0].autoMatchCandidate?.title).toBe('Hollow Knight');
    });

    it('combines non-empty values from multiple note and comment columns with " | "', () => {
      const csv = [
        'title,type,format,Note,Notes,Additional Notes,Comment,Comments',
        'Heat,movie,4K Blu-ray,Slipcover,Steelbook,Signed copy,Bought used,Great transfer',
        'Dune,movie,4K Blu-ray,,First pressing,   ,Gift,',
        'Arrival,movie,Blu-ray, , , , , ',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(3);
      expect(rows[0].notes).toBe(
        'Slipcover | Steelbook | Signed copy | Bought used | Great transfer',
      );
      expect(rows[1].notes).toBe('First pressing | Gift');
      expect(rows[2].notes).toBeUndefined();
    });

    it('infers physical vs. digital from kind column and platform/format keywords', () => {
      const csv = [
        'title,type,format',
        'Blade Runner,movie,4K Blu-ray',
        'Parasite,movie,Apple TV',
        'Arrival,movie,Prime Video',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows.map((r) => r.holdingKind)).toEqual(['physical', 'digital', 'digital']);
    });

    it('parses TV season ranges including commas, semicolons, S-prefix, and en-dashes', () => {
      const csv = [
        'title,type,format,seasons',
        'The Bear,tv,Apple TV,"1-3, 5"',
        'Shogun,show,Blu-ray,"S2–4; 1"',
        'Andor,show,Blu-ray,"S2–S4"',
        'Reversed Show,series,DVD,"4-2, 0, bad"',
        'Movie With Seasons,movie,Blu-ray,"1-3"',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(5);

      expect(rows[0].mediaType).toBe('tv');
      expect(rows[0].ownedSeasons).toEqual([1, 2, 3, 5]);

      expect(rows[1].mediaType).toBe('tv');
      expect(rows[1].ownedSeasons).toEqual([1, 2, 3, 4]);

      expect(rows[2].mediaType).toBe('tv');
      expect(rows[2].ownedSeasons).toEqual([2, 3, 4]);

      expect(rows[3].mediaType).toBe('tv');
      expect(rows[3].ownedSeasons).toEqual([2, 3, 4]);

      expect(rows[4].mediaType).toBe('movie');
      expect(rows[4].ownedSeasons).toBeUndefined();
    });

    it('parses allSeasons tokens (all, complete, complete series, full, full series) case-insensitively', () => {
      const csv = [
        'title,type,format,seasons',
        'Show A,tv,Blu-ray,all',
        'Show B,tv,Blu-ray,COMPLETE',
        'Show C,tv,DVD,Complete Series',
        'Show D,tv,Blu-ray,full',
        'Show E,tv,Blu-ray,Full   Series',
        'Show F,tv,Blu-ray,"1-2, all"',
        'Movie G,movie,Blu-ray,Complete Series',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(7);

      for (let i = 0; i < 5; i++) {
        expect(rows[i].allSeasons).toBe(true);
        expect(rows[i].ownedSeasons).toBeUndefined();
      }

      expect(rows[5].allSeasons).toBe(true);
      expect(rows[5].ownedSeasons).toEqual([1, 2]);

      expect(rows[6].mediaType).toBe('movie');
      expect(rows[6].allSeasons).toBeUndefined();
    });

    it('defaults tv_csv rows without a type column to tv and parses seasons', () => {
      const csv = [
        'title,year,format,seasons',
        'Severance,2022,Apple TV,"1-2"',
        'Andor,2022,4K Blu-ray,all',
      ].join('\n');

      const rows = ImportService.parseCsvText('tv_csv', csv, []);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        mediaType: 'tv',
        title: 'Severance',
        year: 2022,
        holdingKind: 'digital',
        platformOrFormat: 'Apple TV',
        ownedSeasons: [1, 2],
      });
      expect(rows[1]).toMatchObject({
        mediaType: 'tv',
        title: 'Andor',
        year: 2022,
        holdingKind: 'physical',
        platformOrFormat: '4K Blu-ray',
        allSeasons: true,
      });
    });

    it('lets an explicit type column override the movies_csv or tv_csv default', () => {
      const moviesCsv = [
        'title,type,format,seasons',
        'Arrival,movie,4K Blu-ray,',
        'The Bear,,Apple TV,1-2',
        'Shogun,tv,Blu-ray,1',
      ].join('\n');

      const movieRows = ImportService.parseCsvText('movies_csv', moviesCsv, []);
      expect(movieRows.map((r) => r.mediaType)).toEqual(['movie', 'movie', 'tv']);
      expect(movieRows[2].ownedSeasons).toEqual([1]);

      const tvCsv = [
        'title,type,format,seasons',
        'Severance,,Apple TV,1-2',
        'Heat,movie,4K Blu-ray,',
        'Dune,film,Blu-ray,',
      ].join('\n');

      const tvRows = ImportService.parseCsvText('tv_csv', tvCsv, []);
      expect(tvRows.map((r) => r.mediaType)).toEqual(['tv', 'movie', 'movie']);
      expect(tvRows[0].ownedSeasons).toEqual([1, 2]);
    });

    it('splits TV rows with both a physical format and digital_source(s) via tv_csv without a type column', () => {
      const csv = [
        'title,store,format,seasons,notes',
        'Andor,"Apple TV; Disney+",4K Blu-ray,1,Steelbook',
      ].join('\n');

      const rows = ImportService.parseCsvText('tv_csv', csv, []);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({
        mediaType: 'tv',
        title: 'Andor',
        holdingKind: 'physical',
        platformOrFormat: '4K Blu-ray',
        ownedSeasons: [1],
      });
      expect(rows[1]).toMatchObject({
        mediaType: 'tv',
        title: 'Andor',
        holdingKind: 'digital',
        platformOrFormat: 'Apple TV',
        ownedSeasons: [1],
      });
      expect(rows[2]).toMatchObject({
        mediaType: 'tv',
        title: 'Andor',
        holdingKind: 'digital',
        platformOrFormat: 'Disney+',
        ownedSeasons: [1],
      });
    });

    it('skips blank lines and rows with empty titles', () => {
      const csv = [
        'title,format',
        '',
        ' ,Blu-ray',
        'Arrival,4K Blu-ray',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].title).toBe('Arrival');
    });

    it('imports a single digital Holding from source, digital source, digital_source, digital platform, digital_platform, streaming, or store columns', () => {
      const headers = [
        'source',
        'digital source',
        'digital_source',
        'Digital Platform',
        'digital_platform',
        'streaming',
        'store',
      ];

      for (const header of headers) {
        const csv = [
          `title,type,year,${header}`,
          'Parasite,movie,2019,Vudu',
        ].join('\n');

        const rows = ImportService.parseCsvText('movies_csv', csv, []);
        expect(rows, `header "${header}"`).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          mediaType: 'movie',
          title: 'Parasite',
          year: 2019,
          holdingKind: 'digital',
          platformOrFormat: 'Vudu',
        });
      }
    });

    it('splits physical format and Digital Platform columns regardless of column order', () => {
      const formatFirst = [
        'title,type,format,Digital Platform',
        'Heat,movie,4K UHD Blu-ray,Movies Anywhere; Vudu',
      ].join('\n');

      const digitalFirst = [
        'title,type,Digital Platform,format',
        'Heat,movie,Movies Anywhere / Vudu,4K UHD Blu-ray',
      ].join('\n');

      for (const csv of [formatFirst, digitalFirst]) {
        const rows = ImportService.parseCsvText('movies_csv', csv, []);
        expect(rows.map((r) => ({ kind: r.holdingKind, platform: r.platformOrFormat }))).toEqual([
          { kind: 'physical', platform: '4K UHD Blu-ray' },
          { kind: 'digital', platform: 'Movies Anywhere' },
          { kind: 'digital', platform: 'Vudu' },
        ]);
      }
    });

    it('splits multi-value digital source cells separated by semicolons, slashes, or commas', () => {
      const csv = [
        'title,type,digital_source',
        'Dune,movie,Apple TV; Prime Video',
        'Arrival,movie,Vudu / Movies Anywhere',
        'Interstellar,movie,"Apple TV, Google TV"',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows.map((r) => ({ title: r.title, kind: r.holdingKind, platform: r.platformOrFormat }))).toEqual([
        { title: 'Dune', kind: 'digital', platform: 'Apple TV' },
        { title: 'Dune', kind: 'digital', platform: 'Prime Video' },
        { title: 'Arrival', kind: 'digital', platform: 'Vudu' },
        { title: 'Arrival', kind: 'digital', platform: 'Movies Anywhere' },
        { title: 'Interstellar', kind: 'digital', platform: 'Apple TV' },
        { title: 'Interstellar', kind: 'digital', platform: 'Google TV' },
      ]);
      // Each split row has a unique id so it can be edited or skipped independently
      expect(new Set(rows.map((r) => r.id)).size).toBe(6);
    });

    it('splits rows with both a physical format and digital source(s) into separate draft rows regardless of column order', () => {
      const csv = [
        'title,type,store,format,seasons,notes',
        'Andor,tv,"Apple TV; Disney+",4K Blu-ray,1,Steelbook',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({
        mediaType: 'tv',
        title: 'Andor',
        holdingKind: 'physical',
        platformOrFormat: '4K Blu-ray',
        ownedSeasons: [1],
        notes: 'Steelbook',
        resolution: 'create_new',
      });
      expect(rows[1]).toMatchObject({
        mediaType: 'tv',
        title: 'Andor',
        holdingKind: 'digital',
        platformOrFormat: 'Apple TV',
        ownedSeasons: [1],
        notes: 'Steelbook',
        resolution: 'create_new',
      });
      expect(rows[2]).toMatchObject({
        mediaType: 'tv',
        title: 'Andor',
        holdingKind: 'digital',
        platformOrFormat: 'Disney+',
        ownedSeasons: [1],
        notes: 'Steelbook',
        resolution: 'create_new',
      });
      expect(new Set(rows.map((r) => r.id)).size).toBe(3);
    });

    it('performs Smart Merge duplicate detection ignoring case and punctuation, scoped by mediaType', () => {
      const csv = [
        'title,platform,kind',
        'the witcher 3 - wild hunt,PS5,physical',
        'Elden Ring,Steam,digital',
      ].join('\n');

      const rows = ImportService.parseCsvText('games_csv', csv, SEED_TITLES);
      expect(rows).toHaveLength(2);

      // Duplicate of existing seed title
      expect(rows[0].resolution).toBe('attach_holding');
      expect(rows[0].existingTitleId).toBe('title-witcher-3');
      expect(rows[0].existingTitleName).toBe('The Witcher 3: Wild Hunt');
      expect(rows[0].autoMatchCandidate).toBeUndefined();

      // New title gets auto-matched
      expect(rows[1].resolution).toBe('create_new');
      expect(rows[1].existingTitleId).toBeUndefined();
      expect(rows[1].autoMatchCandidate?.title).toBe('Elden Ring');

      // Same title under a different mediaType must NOT be treated as duplicate
      const movieRows = ImportService.parseCsvText(
        'movies_csv',
        'title,format\nThe Witcher 3: Wild Hunt,Blu-ray',
        SEED_TITLES,
      );
      expect(movieRows[0].resolution).toBe('create_new');
      expect(movieRows[0].existingTitleId).toBeUndefined();
    });

    it('normalizes inverted articles in draft rows while keeping "&"/"and" and spaced dashes as written, and deduplicates across all equivalences', () => {
      const existing = [
        ...SEED_TITLES,
        {
          ...SEED_TITLES[0],
          id: 'title-fast-and-furious',
          mediaType: 'movie' as const,
          title: 'Fast & Furious',
        },
        {
          ...SEED_TITLES[0],
          id: 'title-matrix',
          mediaType: 'movie' as const,
          title: 'The Matrix',
        },
      ];

      const csv = [
        'title,format',
        '"Matrix, The",Blu-ray',
        '"Fast and Furious",4K',
        '"Lord of the Rings, The - Two Towers",Blu-ray',
        '"Good & Evil",DVD',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, existing);
      expect(rows.map((r) => r.title)).toEqual([
        'The Matrix',
        'Fast and Furious',
        'The Lord of the Rings - Two Towers',
        'Good & Evil',
      ]);

      expect(rows[0].resolution).toBe('attach_holding');
      expect(rows[0].existingTitleId).toBe('title-matrix');

      expect(rows[1].resolution).toBe('attach_holding');
      expect(rows[1].existingTitleId).toBe('title-fast-and-furious');
    });
  });

  describe('loadSamplePreset', () => {
    const cases: {
      kind: ImportSourceKind;
      expectedDuplicateName?: string;
      expectedCount: number;
    }[] = [
      { kind: 'movies_csv', expectedCount: 2 },
      { kind: 'tv_csv', expectedDuplicateName: 'Better Call Saul', expectedCount: 2 },
      { kind: 'books_csv', expectedDuplicateName: 'Piranesi', expectedCount: 2 },
      { kind: 'calibre_library', expectedDuplicateName: 'Project Hail Mary', expectedCount: 3 },
      { kind: 'games_csv', expectedDuplicateName: 'The Witcher 3: Wild Hunt', expectedCount: 3 },
      { kind: 'mp3_folder', expectedDuplicateName: 'In Rainbows', expectedCount: 2 },
    ];

    for (const { kind, expectedDuplicateName, expectedCount } of cases) {
      it(`loads ${kind} preset${expectedDuplicateName ? ` and detects duplicate "${expectedDuplicateName}"` : ''} against seed titles`, () => {
        const rows = ImportService.loadSamplePreset(kind, SEED_TITLES);
        expect(rows).toHaveLength(expectedCount);

        if (expectedDuplicateName) {
          const duplicates = rows.filter((r) => r.resolution === 'attach_holding');
          expect(duplicates.map((r) => r.existingTitleName)).toContain(expectedDuplicateName);
        }

        const newRows = rows.filter((r) => r.resolution === 'create_new');
        expect(newRows.length).toBeGreaterThan(0);
      });
    }

    it('includes tracklist hints for mp3_folder preset and season hints for tv_csv preset', () => {
      const mp3Rows = ImportService.loadSamplePreset('mp3_folder', SEED_TITLES);
      const ram = mp3Rows.find((r) => r.title === 'Random Access Memories');
      expect(ram?.tracklistHint?.length).toBeGreaterThan(0);
      expect(ram?.trackCountHint).toBe(13);

      const tvRows = ImportService.loadSamplePreset('tv_csv', SEED_TITLES);
      const bcs = tvRows.find((r) => r.title === 'Better Call Saul');
      expect(bcs?.ownedSeasons).toEqual([6]);
    });
  });

  describe('browser Calibre metadata.opf parsing', () => {
    it('extracts title, creators, publisher, ISBN, and publication year from metadata.opf XML via importCalibreFiles', async () => {
      const xml = `<?xml version="1.0" encoding="utf-8"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
            <dc:title>Piranesi &amp; Friends</dc:title>
            <dc:creator opf:role="aut">Susanna Clarke</dc:creator>
            <dc:publisher>Bloomsbury</dc:publisher>
            <dc:date>2020-09-15T00:00:00+00:00</dc:date>
            <dc:identifier opf:scheme="calibre">42</dc:identifier>
            <dc:identifier opf:scheme="ISBN">9781635575637</dc:identifier>
          </metadata>
        </package>`;

      const files = [new File([xml], 'metadata.opf', { type: 'application/xml' })];
      const rows = await ImportService.importCalibreFiles(files, []);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        mediaType: 'book',
        title: 'Piranesi & Friends',
        year: 2020,
        creatorHint: 'Susanna Clarke',
        publisherHint: 'Bloomsbury',
        isbnHint: '9781635575637',
        holdingKind: 'digital',
        platformOrFormat: 'Calibre EPUB',
        resolution: 'create_new',
      });
    });

    it('imports metadata.opf files and skips Calibre 0101-01-01 sentinel dates', async () => {
      const opf = `<package><metadata>
        <dc:title>Project Hail Mary</dc:title>
        <dc:creator>Andy Weir</dc:creator>
        <dc:date>0101-01-01T00:00:00+00:00</dc:date>
      </metadata></package>`;

      const files = [
        new File([opf], 'metadata.opf', { type: 'application/xml' }),
        new File(['ignore'], 'cover.jpg', { type: 'image/jpeg' }),
      ];

      const rows = await ImportService.importCalibreFiles(files, SEED_TITLES);
      expect(rows).toHaveLength(1);
      expect(rows[0].title).toBe('Project Hail Mary');
      expect(rows[0].creatorHint).toBe('Andy Weir');
      expect(rows[0].year).toBeUndefined();
      expect(rows[0].resolution).toBe('attach_holding');
    });

    it('throws a clear error when no metadata.opf files are present', async () => {
      await expect(
        ImportService.importCalibreFiles([new File(['hi'], 'readme.txt')], []),
      ).rejects.toThrow(/metadata\.opf/i);
    });
  });

  describe('browser MP3 tag-to-Album grouping', () => {
    it('groups parsed audio tracks into sorted Albums with ordered tracklists and durations', async () => {
      const files = [
        new File(['a'], '02-track.mp3', { type: 'audio/mpeg' }),
        new File(['b'], '01-track.mp3', { type: 'audio/mpeg' }),
        new File(['c'], '01-other.flac', { type: 'audio/flac' }),
      ];

      const stubTags = new Map([
        [
          '02-track.mp3',
          {
            fileName: '02-track.mp3',
            album: 'In Rainbows',
            artist: 'Radiohead',
            title: 'Bodysnatchers',
            trackNumber: 2,
            year: 2007,
            durationSeconds: 242,
          },
        ],
        [
          '01-track.mp3',
          {
            fileName: '01-track.mp3',
            album: 'In Rainbows',
            artist: 'Radiohead',
            title: '15 Step',
            trackNumber: 1,
            year: 2007,
            durationSeconds: 237,
          },
        ],
        [
          '01-other.flac',
          {
            fileName: '01-other.flac',
            album: 'Discovery',
            albumArtist: 'Daft Punk',
            title: 'One More Time',
            trackNumber: 1,
            year: 2001,
            durationSeconds: 320,
          },
        ],
      ]);

      const rows = await ImportService.importMp3Files(
        files,
        SEED_TITLES,
        async (file) => stubTags.get(file.name) ?? null,
      );

      expect(rows).toHaveLength(2);
      expect(rows[0].title).toBe('Discovery');
      expect(rows[0].trackCountHint).toBe(1);
      expect(rows[0].tracklistHint).toEqual([
        { trackNumber: 1, title: 'One More Time', duration: '5:20' },
      ]);

      expect(rows[1].title).toBe('In Rainbows');
      expect(rows[1].resolution).toBe('attach_holding');
      expect(rows[1].trackCountHint).toBe(2);
      expect(rows[1].tracklistHint).toEqual([
        { trackNumber: 1, title: '15 Step', duration: '3:57' },
        { trackNumber: 2, title: 'Bodysnatchers', duration: '4:02' },
      ]);
    });

    it('throws a clear error when no supported audio files are found', async () => {
      await expect(
        ImportService.importMp3Files([new File(['hi'], 'notes.txt')], []),
      ).rejects.toThrow(/audio files/i);
    });
  });

  describe('commitImport', () => {
    it('creates new Titles, merges Holdings onto existing Titles, and counts skipped rows without mutating input', () => {
      const initialCount = SEED_TITLES.length;
      const bcsBefore = SEED_TITLES.find((t) => t.id === 'title-better-call-saul')!;
      const bcsHoldingsBefore = bcsBefore.holdings.length;

      const rows = [
        ...ImportService.loadSamplePreset('movies_csv', SEED_TITLES),
        ...ImportService.loadSamplePreset('tv_csv', SEED_TITLES),
      ];
      const parasiteRow = rows.find((r) => r.title === 'Parasite')!;
      parasiteRow.resolution = 'skip';

      const result = ImportService.commitImport(SEED_TITLES, rows);

      expect(result.created).toBe(2);
      expect(result.merged).toBe(1);
      expect(result.skipped).toBe(1);
      expect(result.titles).toHaveLength(initialCount + 2);

      // Original input is untouched
      expect(SEED_TITLES).toHaveLength(initialCount);
      expect(bcsBefore.holdings).toHaveLength(bcsHoldingsBefore);
      expect(getCombinedOwnedSeasons(bcsBefore)).toEqual([1, 2, 3, 4, 5]);

      // TV Show owned-season merging rolls up the newly attached season
      const bcsAfter = result.titles.find((t) => t.id === 'title-better-call-saul')!;
      expect(bcsAfter.holdings).toHaveLength(bcsHoldingsBefore + 1);
      expect(getCombinedOwnedSeasons(bcsAfter)).toEqual([1, 2, 3, 4, 5, 6]);

      // Newly created Title is auto-matched via assembleTitle
      const arrival = result.titles.find((t) => t.title === 'Arrival')!;
      expect(arrival.match.status).toBe('matched');
      expect(arrival.holdings).toHaveLength(1);
      expect(arrival.holdings[0].platformOrFormat).toBe('4K Blu-ray');

      // Skipped row is excluded
      expect(result.titles.some((t) => t.title === 'Parasite')).toBe(false);
    });

    it('merges multiple Holdings targeting the same existing Title in one commit', () => {
      const rows: ImportDraftRow[] = [
        {
          id: 'imp-1',
          mediaType: 'tv',
          title: 'Severance',
          holdingKind: 'physical',
          platformOrFormat: '4K Blu-ray',
          ownedSeasons: [2, 3],
          existingTitleId: 'title-severance',
          existingTitleName: 'Severance',
          resolution: 'attach_holding',
        },
        {
          id: 'imp-2',
          mediaType: 'tv',
          title: 'Severance',
          holdingKind: 'digital',
          platformOrFormat: 'Prime Video',
          ownedSeasons: [4],
          existingTitleId: 'title-severance',
          existingTitleName: 'Severance',
          resolution: 'attach_holding',
        },
      ];

      const result = ImportService.commitImport(SEED_TITLES, rows);
      expect(result.created).toBe(0);
      expect(result.merged).toBe(2);
      expect(result.skipped).toBe(0);

      const updated = result.titles.find((t) => t.id === 'title-severance')!;
      expect(getCombinedOwnedSeasons(updated)).toEqual([1, 2, 3, 4]);
    });

    it('creates a new Title with metadata hints when unmatched or when attach_holding target is missing', () => {
      const rows: ImportDraftRow[] = [
        {
          id: 'imp-book',
          mediaType: 'book',
          title: 'Unmatched Tome',
          year: 2024,
          holdingKind: 'digital',
          platformOrFormat: 'Calibre EPUB',
          creatorHint: 'Ada Lovelace',
          publisherHint: 'Analytical Press',
          isbnHint: '978-0000000001',
          existingTitleId: 'non-existent-id',
          resolution: 'attach_holding',
        },
        {
          id: 'imp-album',
          mediaType: 'music',
          title: 'Local Demo Tape',
          holdingKind: 'digital',
          platformOrFormat: 'Local MP3',
          creatorHint: 'Bedroom Band',
          tracklistHint: [{ trackNumber: 1, title: 'Intro', duration: '1:23' }],
          resolution: 'create_new',
        },
      ];

      const result = ImportService.commitImport([], rows);
      expect(result.created).toBe(2);
      expect(result.merged).toBe(0);
      expect(result.skipped).toBe(0);

      const book = result.titles.find((t) => t.title === 'Unmatched Tome')!;
      expect(book.match.status).toBe('unmatched');
      expect(book.metadata).toMatchObject({
        mediaType: 'book',
        authors: ['Ada Lovelace'],
        publisher: 'Analytical Press',
        isbn: '978-0000000001',
      });

      const album = result.titles.find((t) => t.title === 'Local Demo Tape')!;
      expect(album.match.status).toBe('unmatched');
      expect(album.metadata).toMatchObject({
        mediaType: 'music',
        artist: 'Bedroom Band',
        tracklist: [{ trackNumber: 1, title: 'Intro', duration: '1:23' }],
      });
    });

    it('marks newly created Titles as needs_review when autoMatchCandidate confidence is below 0.85 and preserves sourceRow', () => {
      const rows = ImportService.parseCsvText(
        'movies_csv',
        'title,year,format\nArrival,2016,Blu-ray',
        [],
      );
      expect(rows[0].rawSource).toBe('Arrival,2016,Blu-ray');
      rows[0].autoMatchCandidate = {
        ...rows[0].autoMatchCandidate!,
        confidence: 0.72,
      };

      const result = ImportService.commitImport([], rows);
      expect(result.created).toBe(1);
      expect(result.titles[0].match.status).toBe('needs_review');
      expect(result.titles[0].match.reviewReasons).toContain('low_confidence');
      expect(result.titles[0].match.sourceRow).toMatchObject({
        title: 'Arrival',
        year: 2016,
        platformOrFormat: 'Blu-ray',
        rawSource: 'Arrival,2016,Blu-ray',
      });
    });

    it('drops sourceRow on clean matched titles and retains it on unmatched titles', () => {
      const rows = ImportService.parseCsvText(
        'movies_csv',
        'title,year,format\nArrival,2016,Blu-ray\nUnknown Film XYZ,1999,DVD',
        [],
      );
      const result = ImportService.commitImport([], rows);
      const arrival = result.titles.find((t) => t.title === 'Arrival')!;
      const unknown = result.titles.find((t) => t.title === 'Unknown Film XYZ')!;

      expect(arrival.match.status).toBe('matched');
      expect(arrival.match.sourceRow).toBeUndefined();
      expect(unknown.match.status).toBe('unmatched');
      expect(unknown.match.sourceRow).toMatchObject({
        title: 'Unknown Film XYZ',
        year: 1999,
        rawSource: 'Unknown Film XYZ,1999,DVD',
      });
    });

    it('merges multiple create_new draft rows with the same mediaType and normalized title in one batch onto a single Title', () => {
      const csv = [
        'title,type,year,format,digital_source',
        'Solaris,movie,1972,4K Blu-ray,"Apple TV; Vudu"',
        'solaris!,movie,1972,,Prime Video',
        'Solaris,tv,2002,DVD,',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(5);

      const result = ImportService.commitImport([], rows);
      expect(result.created).toBe(2);
      expect(result.merged).toBe(3);
      expect(result.skipped).toBe(0);
      expect(result.titles).toHaveLength(2);

      const movie = result.titles.find((t) => t.mediaType === 'movie')!;
      expect(movie.title).toBe('Solaris');
      expect(movie.holdings.map((h) => ({ kind: h.kind, format: h.platformOrFormat }))).toEqual([
        { kind: 'physical', format: '4K Blu-ray' },
        { kind: 'digital', format: 'Apple TV' },
        { kind: 'digital', format: 'Vudu' },
        { kind: 'digital', format: 'Prime Video' },
      ]);

      const tvShow = result.titles.find((t) => t.mediaType === 'tv')!;
      expect(tvShow.title).toBe('Solaris');
      expect(tvShow.holdings).toHaveLength(1);
      expect(tvShow.holdings[0].platformOrFormat).toBe('DVD');
    });
  });

  describe('comic importers', () => {
    it('parses comics_csv rows with issue ranges, writers, and publishers', () => {
      const csv = [
        'title,writer,publisher,year,kind,format,issues,notes',
        'Saga,Brian K. Vaughan,Image Comics,2012,physical,Trade Paperback (TPB),"1-6, 10",Vol 1',
        'Batman,Scott Snyder,DC Comics,2011,digital,CBZ / CBR,13-15,Fill-in',
      ].join('\n');

      const rows = ImportService.parseCsvText('comics_csv', csv, SEED_TITLES);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        mediaType: 'comic',
        title: 'Saga',
        year: 2012,
        holdingKind: 'physical',
        platformOrFormat: 'Trade Paperback (TPB)',
        ownedIssues: [1, 2, 3, 4, 5, 6, 10],
        creatorHint: 'Brian K. Vaughan',
        publisherHint: 'Image Comics',
      });
      expect(rows[1]).toMatchObject({
        mediaType: 'comic',
        title: 'Batman',
        holdingKind: 'digital',
        ownedIssues: [13, 14, 15],
        resolution: 'attach_holding',
        existingTitleId: 'title-batman-new52',
      });
    });

    it('groups .cbz and .cbr archive files into Comic Series draft rows', async () => {
      const files = [
        new File([''], 'Saga #001.cbz'),
        new File([''], 'Saga #002.cbz'),
        new File([''], 'Saga 004.cbr'),
        new File([''], 'notes.txt'),
      ];

      const rows = await ImportService.importComicFiles(files, []);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        mediaType: 'comic',
        title: 'Saga',
        holdingKind: 'digital',
        platformOrFormat: 'CBZ / CBR',
        ownedIssues: [1, 2, 4],
        notes: '3 archive files found',
      });
    });
  });

  describe('when demo mode is off', () => {
    it('does not attach fallback auto-match candidates during import and leaves created Titles unmatched', () => {
      SettingsService.setDemoMode(false);

      const csv = [
        'title,platform,kind',
        'the witcher 3 - wild hunt,PS5,physical',
        'Elden Ring,Steam,digital',
      ].join('\n');

      const rows = ImportService.parseCsvText('games_csv', csv, SEED_TITLES);
      expect(rows).toHaveLength(2);

      // Duplicate detection still works
      expect(rows[0].resolution).toBe('attach_holding');
      expect(rows[0].existingTitleId).toBe('title-witcher-3');

      // New title does NOT receive a fallback autoMatchCandidate
      expect(rows[1].resolution).toBe('create_new');
      expect(rows[1].autoMatchCandidate).toBeUndefined();

      const result = ImportService.commitImport([], [rows[1]]);
      expect(result.created).toBe(1);
      expect(result.titles[0].match.status).toBe('unmatched');
    });

    it('returns no rows from loadSamplePreset when demo mode is off', () => {
      SettingsService.setDemoMode(false);
      expect(ImportService.loadSamplePreset('movies_csv', SEED_TITLES)).toEqual([]);
    });

    it('matches movie and TV rows against live TMDB even when demo mode is off, deduplicates lookups, and propagates posters', async () => {
      SettingsService.setDemoMode(false);
      SettingsService.saveSettings({
        tmdbApiKey: 'test-tmdb-key',
        comicVineApiKey: '',
        googleClientId: '',
      });

      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('search/movie') && url.includes('Interstellar')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: 157336,
                  title: 'Interstellar',
                  release_date: '2014-11-05',
                  poster_path: '/interstellar.jpg',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('search/tv') && url.includes('Severance')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: 95396,
                  name: 'Severance',
                  first_air_date: '2022-02-18',
                  poster_path: '/severance.jpg',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/movie/157336?')) {
          return new Response(
            JSON.stringify({
              runtime: 169,
              genres: [{ name: 'Adventure' }, { name: 'Sci-Fi' }],
              credits: {
                crew: [{ name: 'Christopher Nolan', job: 'Director' }],
                cast: [{ name: 'Matthew McConaughey' }, { name: 'Anne Hathaway' }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/tv/95396?')) {
          return new Response(
            JSON.stringify({
              number_of_seasons: 2,
              status: 'Returning Series',
              created_by: [{ name: 'Dan Erickson' }],
              genres: [{ name: 'Drama' }, { name: 'Thriller' }],
              credits: {
                cast: [{ name: 'Adam Scott' }, { name: 'Britt Lower' }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      const rows: ImportDraftRow[] = [
        {
          id: 'r1',
          mediaType: 'movie',
          title: 'Interstellar',
          year: 2014,
          holdingKind: 'physical',
          platformOrFormat: '4K Blu-ray',
          resolution: 'create_new',
        },
        {
          id: 'r2',
          mediaType: 'movie',
          title: 'Interstellar',
          year: 2014,
          holdingKind: 'digital',
          platformOrFormat: 'Apple TV',
          resolution: 'create_new',
        },
        {
          id: 'r3',
          mediaType: 'movie',
          title: 'Existing Movie',
          holdingKind: 'digital',
          platformOrFormat: 'Plex',
          existingTitleId: 'existing-1',
          existingTitleName: 'Existing Movie',
          resolution: 'attach_holding',
        },
        {
          id: 'r4',
          mediaType: 'tv',
          title: 'Severance',
          year: 2022,
          holdingKind: 'physical',
          platformOrFormat: 'Blu-ray',
          resolution: 'create_new',
        },
        {
          id: 'r5',
          mediaType: 'movie',
          title: 'Obscure Unmatched Film',
          holdingKind: 'physical',
          platformOrFormat: 'DVD',
          resolution: 'create_new',
        },
      ];

      const matchedByRowId = new Map<string, ImportDraftRow['autoMatchCandidate']>();
      const result = await ImportService.matchImportedRowsWithTmdb(rows, {
        onGroupResult: ({ rowIds, candidate }) => {
          for (const id of rowIds) matchedByRowId.set(id, candidate);
        },
      });

      expect(result.authErrorNotice).toBeUndefined();
      // r1 + r2 deduplicated, r3 skipped because it attaches to an existing Title
      expect(result.total).toBe(3);
      expect(result.completed).toBe(3);
      // 3 search calls + 2 detail enrichment calls (Interstellar + Severance)
      expect(fetchMock).toHaveBeenCalledTimes(5);

      expect(matchedByRowId.get('r1')?.externalId).toBe('tmdb-movie-157336');
      expect(matchedByRowId.get('r1')?.coverImageUrl).toBe(
        'https://image.tmdb.org/t/p/w342/interstellar.jpg',
      );
      expect(matchedByRowId.get('r1')?.metadata).toMatchObject({
        mediaType: 'movie',
        director: 'Christopher Nolan',
        runtimeMinutes: 169,
        cast: ['Matthew McConaughey', 'Anne Hathaway'],
        genres: ['Adventure', 'Sci-Fi'],
      });
      expect(matchedByRowId.get('r2')?.externalId).toBe('tmdb-movie-157336');
      expect(matchedByRowId.has('r3')).toBe(false);
      expect(matchedByRowId.get('r4')?.externalId).toBe('tmdb-tv-95396');
      expect(matchedByRowId.get('r4')?.metadata).toMatchObject({
        mediaType: 'tv',
        creator: 'Dan Erickson',
        totalSeasons: 2,
        status: 'Returning Series',
        cast: ['Adam Scott', 'Britt Lower'],
        genres: ['Drama', 'Thriller'],
      });
      expect(matchedByRowId.get('r5')).toBeUndefined();

      // Verify poster propagates on commitImport
      const commit = ImportService.commitImport([], [
        { ...rows[0], autoMatchCandidate: matchedByRowId.get('r1') },
      ]);
      expect(commit.titles[0].coverImageUrl).toBe(
        'https://image.tmdb.org/t/p/w342/interstellar.jpg',
      );
    });

    it('stops issuing further TMDB requests and returns authErrorNotice on HTTP 401', async () => {
      SettingsService.setDemoMode(false);
      SettingsService.saveSettings({
        tmdbApiKey: 'bad-key',
        comicVineApiKey: '',
        googleClientId: '',
      });

      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('Unauthorized', { status: 401 }));
      vi.stubGlobal('fetch', fetchMock);

      const rows: ImportDraftRow[] = [
        {
          id: 'r1',
          mediaType: 'movie',
          title: 'Movie One',
          holdingKind: 'physical',
          platformOrFormat: 'Blu-ray',
          resolution: 'create_new',
        },
        {
          id: 'r2',
          mediaType: 'movie',
          title: 'Movie Two',
          holdingKind: 'physical',
          platformOrFormat: 'Blu-ray',
          resolution: 'create_new',
        },
      ];

      const result = await ImportService.matchImportedRowsWithTmdb(rows, { concurrency: 1 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.authErrorNotice).toMatch(/401/);
      expect(result.completed).toBe(0);
    });

    it('expands allSeasons on commit when a TV match provides totalSeasons > 0', () => {
      const rows: ImportDraftRow[] = [
        {
          id: 'imp-all-matched',
          mediaType: 'tv',
          title: 'Matched Show',
          year: 2018,
          holdingKind: 'physical',
          platformOrFormat: 'Blu-ray Box Set',
          allSeasons: true,
          resolution: 'create_new',
          autoMatchCandidate: {
            externalId: 'tmdb-tv-999',
            source: 'TMDB',
            mediaType: 'tv',
            title: 'Matched Show',
            year: 2018,
            confidence: 0.95,
            subtitle: 'TV Series · 4 seasons',
            coverGradient: 'linear-gradient(155deg, #000 0%, #111 100%)',
            coverAccent: '#fff',
            coverMonogram: 'MS',
            metadata: {
              mediaType: 'tv',
              creator: 'Creator',
              cast: [],
              totalSeasons: 4,
              status: 'Ended',
              genres: ['Drama'],
              synopsis: 'Test show.',
            },
          },
        },
        {
          id: 'imp-all-unmatched',
          mediaType: 'tv',
          title: 'Unmatched Show',
          year: 2020,
          holdingKind: 'physical',
          platformOrFormat: 'DVD',
          allSeasons: true,
          resolution: 'create_new',
        },
      ];

      const result = ImportService.commitImport([], rows);
      const matched = result.titles.find((t) => t.title === 'Matched Show');
      const unmatched = result.titles.find((t) => t.title === 'Unmatched Show');

      expect(matched?.holdings[0].allSeasons).toBe(true);
      expect(matched?.holdings[0].ownedSeasons).toEqual([1, 2, 3, 4]);
      expect(getCombinedOwnedSeasons(matched!)).toEqual([1, 2, 3, 4]);

      expect(unmatched?.holdings[0].allSeasons).toBe(true);
      expect(unmatched?.holdings[0].ownedSeasons).toBeUndefined();
    });

    it('expands allSeasons when attaching a holding to an existing matched TV Title', () => {
      const existingTv = SEED_TITLES.find((t) => t.mediaType === 'tv' && t.match.status === 'matched');
      expect(existingTv).toBeDefined();
      const totalSeasons =
        existingTv!.metadata.mediaType === 'tv' ? existingTv!.metadata.totalSeasons : 0;
      expect(totalSeasons).toBeGreaterThan(0);

      const rows: ImportDraftRow[] = [
        {
          id: 'imp-attach-all',
          mediaType: 'tv',
          title: existingTv!.title,
          holdingKind: 'physical',
          platformOrFormat: 'Complete Series Box Set',
          allSeasons: true,
          existingTitleId: existingTv!.id,
          existingTitleName: existingTv!.title,
          resolution: 'attach_holding',
        },
      ];

      const result = ImportService.commitImport([existingTv!], rows);
      const updated = result.titles.find((t) => t.id === existingTv!.id)!;
      const attached = updated.holdings[updated.holdings.length - 1];
      expect(attached.allSeasons).toBe(true);
      expect(attached.ownedSeasons).toEqual(
        Array.from({ length: totalSeasons }, (_, i) => i + 1),
      );
    });
  });

  describe('CSV tags, labels, and lists as Lists', () => {
    const csvPresets: { kind: ImportSourceKind; extraHeader: string; extraRow: string }[] = [
      { kind: 'movies_csv', extraHeader: 'format', extraRow: 'Blu-ray' },
      { kind: 'tv_csv', extraHeader: 'format', extraRow: 'Blu-ray' },
      { kind: 'books_csv', extraHeader: 'author,format', extraRow: 'Jane Doe,Hardcover' },
      { kind: 'comics_csv', extraHeader: 'writer,format', extraRow: 'Scott Snyder,TPB' },
      { kind: 'games_csv', extraHeader: 'platform,kind', extraRow: 'Switch,physical' },
    ];

    it('recognizes tag, tags, label, labels, list, and lists headers (case-insensitive) across all CSV presets', () => {
      const matchingHeaders = ['tag', 'Tag', 'tags', 'TAGS', 'label', 'Label', 'labels', 'list', 'List', 'lists', 'Lists'];

      for (const preset of csvPresets) {
        for (const header of matchingHeaders) {
          const csv = [
            `title,${preset.extraHeader},${header}`,
            `Example Title,${preset.extraRow},Favorites`,
          ].join('\n');

          const rows = ImportService.parseCsvText(preset.kind, csv, []);
          expect(rows, `${preset.kind} with "${header}"`).toHaveLength(1);
          expect(rows[0].listNames, `${preset.kind} with "${header}"`).toEqual(['Favorites']);
        }
      }
    });

    it('does not match unrelated headers like playlist or catalog', () => {
      const csv = [
        'title,type,format,playlist,catalog,tagline,labeled,listing',
        'Arrival,movie,Blu-ray,Weekend,Main2026,Great movie,yes,1',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].listNames).toBeUndefined();
    });

    it('splits values on commas and semicolons, trims whitespace, deduplicates case-insensitively, and unions across multiple matching columns', () => {
      const csv = [
        'title,type,format,Tags,Labels,List',
        'Arrival,movie,Blu-ray,"Sci-Fi, Favorites; Award Winner","favorites; Comfort Watch","SCI-FI,  , ; Rewatch"',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].listNames).toEqual([
        'Sci-Fi',
        'Favorites',
        'Award Winner',
        'Comfort Watch',
        'Rewatch',
      ]);
    });

    it('leaves listNames undefined when matching columns are empty or only delimiters', () => {
      const csv = [
        'title,type,format,tags,lists',
        'Arrival,movie,Blu-ray," , ; ",""',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_csv', csv, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].listNames).toBeUndefined();
    });

    it('matches existing Lists case-insensitively, creates missing Lists with rotating colors, and skips unused Lists from skipped rows', () => {
      const rows: ImportDraftRow[] = [
        {
          id: 'imp-1',
          mediaType: 'movie',
          title: 'Arrival',
          holdingKind: 'physical',
          platformOrFormat: '4K Blu-ray',
          listNames: ['all-time favorites', 'Sci-Fi Classics', 'Steelbooks'],
          resolution: 'create_new',
        },
        {
          id: 'imp-2',
          mediaType: 'movie',
          title: 'Ex Machina',
          holdingKind: 'digital',
          platformOrFormat: 'Apple TV',
          listNames: ['sci-fi classics', 'Director Picks'],
          resolution: 'create_new',
        },
        {
          id: 'imp-3',
          mediaType: 'movie',
          title: 'Skipped Film',
          holdingKind: 'digital',
          platformOrFormat: 'Apple TV',
          listNames: ['Should Not Be Created'],
          resolution: 'skip',
        },
      ];

      const listsBefore = SEED_LISTS.length;
      const result = ImportService.commitImport([], rows, SEED_LISTS);

      expect(result.created).toBe(2);
      expect(result.skipped).toBe(1);
      // Original list array is not mutated
      expect(SEED_LISTS).toHaveLength(listsBefore);

      // 3 new lists created: Sci-Fi Classics, Steelbooks, Director Picks
      expect(result.lists).toHaveLength(listsBefore + 3);

      const sciFi = result.lists.find((l) => l.name === 'Sci-Fi Classics')!;
      const steelbooks = result.lists.find((l) => l.name === 'Steelbooks')!;
      const directorPicks = result.lists.find((l) => l.name === 'Director Picks')!;
      expect(sciFi).toBeDefined();
      expect(steelbooks).toBeDefined();
      expect(directorPicks).toBeDefined();
      expect(result.lists.some((l) => l.name === 'Should Not Be Created')).toBe(false);

      // Rotating colors from LIST_COLORS based on index
      expect(sciFi.color).toBe(LIST_COLORS[listsBefore % LIST_COLORS.length]);
      expect(steelbooks.color).toBe(LIST_COLORS[(listsBefore + 1) % LIST_COLORS.length]);
      expect(directorPicks.color).toBe(LIST_COLORS[(listsBefore + 2) % LIST_COLORS.length]);

      const arrival = result.titles.find((t) => t.title === 'Arrival')!;
      expect(arrival.listIds).toEqual(['shelf-favorites', sciFi.id, steelbooks.id]);

      const exMachina = result.titles.find((t) => t.title === 'Ex Machina')!;
      expect(exMachina.listIds).toEqual([sciFi.id, directorPicks.id]);
    });

    it('unions imported listIds onto existing Titles on attach_holding without dropping existing listIds', () => {
      const target = SEED_TITLES.find((t) => t.id === 'title-dune-p2')!;
      const existingListIds = [...target.listIds];

      const rows: ImportDraftRow[] = [
        {
          id: 'imp-merge',
          mediaType: 'movie',
          title: 'Dune: Part Two',
          holdingKind: 'digital',
          platformOrFormat: 'Prime Video',
          listNames: ['all-time favorites', 'up next', 'Desert Epics'],
          existingTitleId: target.id,
          existingTitleName: target.title,
          resolution: 'attach_holding',
        },
      ];

      const result = ImportService.commitImport(SEED_TITLES, rows, SEED_LISTS);
      expect(result.merged).toBe(1);

      const desertEpics = result.lists.find((l) => l.name === 'Desert Epics')!;
      expect(desertEpics).toBeDefined();

      const updated = result.titles.find((t) => t.id === target.id)!;
      expect(updated.listIds).toEqual([...existingListIds, 'shelf-up-next', desertEpics.id]);
      // Original target is untouched
      expect(target.listIds).toEqual(existingListIds);
    });
  });

  describe('multi-value format and platform splitting', () => {
    it('splits comma- and semicolon-separated formats across all CSV importers', () => {
      const movieRows = ImportService.parseCsvText(
        'movies_csv',
        'title,year,format,notes\nHeat,1995,"Bluray, DVD",Shelf A',
        [],
      );
      expect(movieRows.map((r) => ({ kind: r.holdingKind, format: r.platformOrFormat, notes: r.notes }))).toEqual([
        { kind: 'physical', format: 'Bluray', notes: 'Shelf A' },
        { kind: 'physical', format: 'DVD', notes: 'Shelf A' },
      ]);
      expect(new Set(movieRows.map((r) => r.id)).size).toBe(2);

      const tvRows = ImportService.parseCsvText(
        'tv_csv',
        'title,format,seasons\nAndor,"4K Blu-ray; DVD Box Set",1',
        [],
      );
      expect(tvRows.map((r) => ({ format: r.platformOrFormat, seasons: r.ownedSeasons }))).toEqual([
        { format: '4K Blu-ray', seasons: [1] },
        { format: 'DVD Box Set', seasons: [1] },
      ]);

      const bookRows = ImportService.parseCsvText(
        'books_csv',
        'title,author,format\nCirce,Madeline Miller,"Hardcover, Kindle"',
        [],
      );
      expect(bookRows.map((r) => ({ kind: r.holdingKind, format: r.platformOrFormat }))).toEqual([
        { kind: 'physical', format: 'Hardcover' },
        { kind: 'digital', format: 'Kindle' },
      ]);

      const comicRows = ImportService.parseCsvText(
        'comics_csv',
        'title,format,issues\nSaga,"Trade Paperback (TPB); Omnibus",1-6',
        [],
      );
      expect(comicRows.map((r) => ({ format: r.platformOrFormat, issues: r.ownedIssues }))).toEqual([
        { format: 'Trade Paperback (TPB)', issues: [1, 2, 3, 4, 5, 6] },
        { format: 'Omnibus', issues: [1, 2, 3, 4, 5, 6] },
      ]);

      const gameRows = ImportService.parseCsvText(
        'games_csv',
        'title,platform\nHades,"Nintendo Switch, Steam"',
        [],
      );
      expect(gameRows.map((r) => ({ kind: r.holdingKind, format: r.platformOrFormat }))).toEqual([
        { kind: 'physical', format: 'Nintendo Switch' },
        { kind: 'digital', format: 'Steam' },
      ]);
    });

    it('preserves slashes in format names like CBZ / CBR and Vudu / Fandango', () => {
      const comicRows = ImportService.parseCsvText(
        'comics_csv',
        'title,format\nSaga,"CBZ / CBR, Kindle / ComiXology"',
        [],
      );
      expect(comicRows.map((r) => ({ kind: r.holdingKind, format: r.platformOrFormat }))).toEqual([
        { kind: 'digital', format: 'CBZ / CBR' },
        { kind: 'digital', format: 'Kindle / ComiXology' },
      ]);

      const tvRows = ImportService.parseCsvText(
        'tv_csv',
        'title,format\nSeverance,"DVD; Vudu / Fandango"',
        [],
      );
      expect(tvRows.map((r) => r.platformOrFormat)).toEqual(['DVD', 'Vudu / Fandango']);
    });

    it('trims whitespace, ignores empty entries, and deduplicates case-insensitively keeping first spelling', () => {
      const rows = ImportService.parseCsvText(
        'movies_csv',
        'title,format\nArrival,"Blu-ray, , DVD, blu-ray; dvd,"',
        [],
      );
      expect(rows.map((r) => r.platformOrFormat)).toEqual(['Blu-ray', 'DVD']);

      const onlySeparators = ImportService.parseCsvText(
        'movies_csv',
        'title,format\nArrival," , ; "',
        [],
      );
      expect(onlySeparators.map((r) => r.platformOrFormat)).toEqual(['Blu-ray']);

      const onlySeparatorsWithDigital = ImportService.parseCsvText(
        'movies_csv',
        'title,format,digital_source\nArrival," , ",Apple TV',
        [],
      );
      expect(onlySeparatorsWithDigital.map((r) => ({ kind: r.holdingKind, format: r.platformOrFormat }))).toEqual([
        { kind: 'digital', format: 'Apple TV' },
      ]);
    });

    it('combines multi-value format with digital_source and merges onto a single Title on commit', () => {
      const rows = ImportService.parseCsvText(
        'movies_csv',
        'title,year,format,digital_source\nSolaris,1972,"Bluray, DVD",Apple TV; Vudu',
        [],
      );
      expect(rows).toHaveLength(4);

      const result = ImportService.commitImport([], rows);
      expect(result.created).toBe(1);
      expect(result.merged).toBe(3);
      expect(result.titles).toHaveLength(1);
      expect(result.titles[0].holdings.map((h) => ({ kind: h.kind, format: h.platformOrFormat }))).toEqual([
        { kind: 'physical', format: 'Bluray' },
        { kind: 'physical', format: 'DVD' },
        { kind: 'digital', format: 'Apple TV' },
        { kind: 'digital', format: 'Vudu' },
      ]);
    });
  });
});
