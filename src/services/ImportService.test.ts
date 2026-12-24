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
});
