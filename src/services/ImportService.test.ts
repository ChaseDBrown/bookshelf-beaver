import { describe, expect, it } from 'vitest';
import { SEED_TITLES } from '../data/seed';
import type { ImportSourceKind } from '../domain/types';
import { IMPORT_SOURCE_PRESETS, ImportService } from './ImportService';

describe('ImportService', () => {
  describe('IMPORT_SOURCE_PRESETS', () => {
    it('defines presets for all 5 import source kinds', () => {
      const kinds = IMPORT_SOURCE_PRESETS.map((p) => p.kind).sort();
      expect(kinds).toEqual([
        'books_csv',
        'calibre_library',
        'games_csv',
        'movies_tv_csv',
        'mp3_folder',
      ]);
    });
  });

  describe('parseCsvText', () => {
    it('returns an empty array for empty or header-only CSV', () => {
      expect(ImportService.parseCsvText('movies_tv_csv', '', [])).toEqual([]);
      expect(
        ImportService.parseCsvText('movies_tv_csv', 'title,type,year,kind,format', []),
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

    it('infers physical vs. digital from kind column and platform/format keywords', () => {
      const csv = [
        'title,type,format',
        'Blade Runner,movie,4K Blu-ray',
        'Parasite,movie,Apple TV',
        'Arrival,movie,Prime Video',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_tv_csv', csv, []);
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

      const rows = ImportService.parseCsvText('movies_tv_csv', csv, []);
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

    it('skips blank lines and rows with empty titles', () => {
      const csv = [
        'title,format',
        '',
        ' ,Blu-ray',
        'Arrival,4K Blu-ray',
      ].join('\n');

      const rows = ImportService.parseCsvText('movies_tv_csv', csv, []);
      expect(rows).toHaveLength(1);
      expect(rows[0].title).toBe('Arrival');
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
        'movies_tv_csv',
        'title,type,format\nThe Witcher 3: Wild Hunt,movie,Blu-ray',
        SEED_TITLES,
      );
      expect(movieRows[0].resolution).toBe('create_new');
      expect(movieRows[0].existingTitleId).toBeUndefined();
    });
  });

  describe('loadSamplePreset', () => {
    const cases: {
      kind: ImportSourceKind;
      expectedDuplicateName: string;
      expectedCount: number;
    }[] = [
      { kind: 'movies_tv_csv', expectedDuplicateName: 'Better Call Saul', expectedCount: 4 },
      { kind: 'books_csv', expectedDuplicateName: 'Piranesi', expectedCount: 2 },
      { kind: 'calibre_library', expectedDuplicateName: 'Project Hail Mary', expectedCount: 3 },
      { kind: 'games_csv', expectedDuplicateName: 'The Witcher 3: Wild Hunt', expectedCount: 3 },
      { kind: 'mp3_folder', expectedDuplicateName: 'In Rainbows', expectedCount: 2 },
    ];

    for (const { kind, expectedDuplicateName, expectedCount } of cases) {
      it(`loads ${kind} preset and detects duplicate "${expectedDuplicateName}" against seed titles`, () => {
        const rows = ImportService.loadSamplePreset(kind, SEED_TITLES);
        expect(rows).toHaveLength(expectedCount);

        const duplicates = rows.filter((r) => r.resolution === 'attach_holding');
        expect(duplicates.map((r) => r.existingTitleName)).toContain(expectedDuplicateName);

        const newRows = rows.filter((r) => r.resolution === 'create_new');
        expect(newRows.length).toBeGreaterThan(0);
      });
    }

    it('includes tracklist hints for mp3_folder preset and season hints for movies_tv_csv preset', () => {
      const mp3Rows = ImportService.loadSamplePreset('mp3_folder', SEED_TITLES);
      const ram = mp3Rows.find((r) => r.title === 'Random Access Memories');
      expect(ram?.tracklistHint?.length).toBeGreaterThan(0);
      expect(ram?.trackCountHint).toBe(13);

      const tvRows = ImportService.loadSamplePreset('movies_tv_csv', SEED_TITLES);
      const bcs = tvRows.find((r) => r.title === 'Better Call Saul');
      expect(bcs?.ownedSeasons).toEqual([6]);
    });
  });

  describe('browser Calibre metadata.opf parsing', () => {
    it('extracts title, creators, publisher, ISBN, and publication year from metadata.opf XML', () => {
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

      const parsed = ImportService.parseCalibreOpfXml(xml);
      expect(parsed).toEqual({
        mediaType: 'book',
        title: 'Piranesi & Friends',
        year: 2020,
        creators: ['Susanna Clarke'],
        publisher: 'Bloomsbury',
        isbn: '9781635575637',
        holdingKind: 'digital',
        platformOrFormat: 'Calibre EPUB',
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
});
