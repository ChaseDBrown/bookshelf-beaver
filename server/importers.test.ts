import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ImporterError,
  formatDuration,
  groupTracksIntoAlbums,
  importCalibreLibrary,
  importMp3Folder,
} from './importers';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createCalibreFixture(dir: string): string {
  const dbPath = path.join(dir, 'metadata.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE books (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        pubdate TEXT,
        path TEXT,
        isbn TEXT,
        author_sort TEXT
      );
      CREATE TABLE authors (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL
      );
      CREATE TABLE books_authors_link (
        id INTEGER PRIMARY KEY,
        book INTEGER NOT NULL,
        author INTEGER NOT NULL
      );
      CREATE TABLE publishers (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL
      );
      CREATE TABLE books_publishers_link (
        id INTEGER PRIMARY KEY,
        book INTEGER NOT NULL,
        publisher INTEGER NOT NULL
      );
      CREATE TABLE identifiers (
        id INTEGER PRIMARY KEY,
        book INTEGER NOT NULL,
        type TEXT NOT NULL,
        val TEXT NOT NULL
      );
      CREATE TABLE data (
        id INTEGER PRIMARY KEY,
        book INTEGER NOT NULL,
        format TEXT NOT NULL
      );

      INSERT INTO books (id, title, pubdate, path, isbn, author_sort) VALUES
        (1, 'Project Hail Mary', '2021-05-04 00:00:00+00:00', 'Andy Weir/Project Hail Mary (1)', '', 'Weir, Andy'),
        (2, 'The Left Hand of Darkness', '1969-03-01 00:00:00+00:00', 'Ursula K. Le Guin/Left Hand (2)', '9780441478125', 'Le Guin, Ursula K.'),
        (3, 'Undated Draft', '0101-01-01 00:00:00+00:00', 'Anon/Draft (3)', '', 'Anon');

      INSERT INTO authors (id, name) VALUES
        (1, 'Andy Weir'),
        (2, 'Ursula K. Le Guin');

      INSERT INTO books_authors_link (id, book, author) VALUES
        (1, 1, 1),
        (2, 2, 2);

      INSERT INTO publishers (id, name) VALUES
        (1, 'Ballantine Books'),
        (2, 'Ace Books');

      INSERT INTO books_publishers_link (id, book, publisher) VALUES
        (1, 1, 1),
        (2, 2, 2);

      INSERT INTO identifiers (id, book, type, val) VALUES
        (1, 1, 'isbn', '9780593135204'),
        (2, 1, 'goodreads', '54493401');

      INSERT INTO data (id, book, format) VALUES
        (1, 1, 'EPUB'),
        (2, 1, 'MOBI'),
        (3, 2, 'AZW3');
    `);
  } finally {
    db.close();
  }
  return dbPath;
}

function encodeSyncsafeInt(value: number): number[] {
  return [
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
  ];
}

function createTextFrame(id: string, value: string): Buffer {
  const textBytes = Buffer.from(value, 'utf8');
  // Encoding byte 0x03 = UTF-8
  const payload = Buffer.concat([Buffer.from([0x03]), textBytes]);
  const header = Buffer.alloc(10);
  header.write(id, 0, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  header.writeUInt16BE(0, 8);
  return Buffer.concat([header, payload]);
}

function createMinimalMp3WithId3(tags: {
  title: string;
  artist: string;
  albumArtist?: string;
  album: string;
  year?: string;
  track?: string;
}): Buffer {
  const frames: Buffer[] = [
    createTextFrame('TIT2', tags.title),
    createTextFrame('TPE1', tags.artist),
    createTextFrame('TALB', tags.album),
  ];
  if (tags.albumArtist) frames.push(createTextFrame('TPE2', tags.albumArtist));
  if (tags.year) frames.push(createTextFrame('TYER', tags.year));
  if (tags.track) frames.push(createTextFrame('TRCK', tags.track));

  const body = Buffer.concat(frames);
  const id3Header = Buffer.from([
    0x49, 0x44, 0x33, // 'ID3'
    0x03, 0x00, // v2.3.0
    0x00, // flags
    ...encodeSyncsafeInt(body.length),
  ]);

  // Append a few valid MPEG-1 Layer III 128kbps 44.1kHz mono frames (417 bytes each)
  const mpegFrame = Buffer.alloc(417, 0);
  mpegFrame[0] = 0xff;
  mpegFrame[1] = 0xfb;
  mpegFrame[2] = 0x90;
  mpegFrame[3] = 0x00;

  return Buffer.concat([id3Header, body, mpegFrame, mpegFrame, mpegFrame, mpegFrame]);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('formatDuration', () => {
  it('formats seconds as m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(274.4)).toBe('4:34');
    expect(formatDuration(359.6)).toBe('6:00');
    expect(formatDuration(undefined)).toBe('0:00');
    expect(formatDuration(-10)).toBe('0:00');
  });
});

describe('importCalibreLibrary', () => {
  it('reads books, authors, publishers, ISBNs, years, and formats from a directory path', () => {
    const dir = createTempDir('calibre-fixture-');
    createCalibreFixture(dir);

    const candidates = importCalibreLibrary(dir);
    expect(candidates).toHaveLength(3);

    const phm = candidates.find((c) => c.title === 'Project Hail Mary');
    expect(phm).toMatchObject({
      mediaType: 'book',
      title: 'Project Hail Mary',
      subtitle: 'Andy Weir',
      creators: ['Andy Weir'],
      publisher: 'Ballantine Books',
      isbn: '9780593135204',
      year: 2021,
      holdingKind: 'digital',
      platformOrFormat: 'Calibre EPUB',
    });
    expect(phm?.notes).toContain('EPUB, MOBI');

    const lhd = candidates.find((c) => c.title === 'The Left Hand of Darkness');
    expect(lhd).toMatchObject({
      mediaType: 'book',
      title: 'The Left Hand of Darkness',
      subtitle: 'Ursula K. Le Guin',
      publisher: 'Ace Books',
      isbn: '9780441478125',
      year: 1969,
      holdingKind: 'digital',
      platformOrFormat: 'Calibre AZW3',
    });

    const undated = candidates.find((c) => c.title === 'Undated Draft');
    expect(undated?.year).toBeUndefined();
    expect(undated?.platformOrFormat).toBe('Calibre EPUB');
    expect(undated?.holdingKind).toBe('digital');
  });

  it('also accepts a direct metadata.db file path', () => {
    const dir = createTempDir('calibre-direct-');
    const dbPath = createCalibreFixture(dir);

    const candidates = importCalibreLibrary(dbPath);
    expect(candidates).toHaveLength(3);
    expect(candidates.some((c) => c.title === 'Project Hail Mary')).toBe(true);
  });

  it('handles minimal Calibre databases with only the books table', () => {
    const dir = createTempDir('calibre-minimal-');
    const dbPath = path.join(dir, 'metadata.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
      INSERT INTO books (id, title) VALUES (1, 'Minimal Book');
    `);
    db.close();

    const candidates = importCalibreLibrary(dir);
    expect(candidates).toEqual([
      {
        mediaType: 'book',
        title: 'Minimal Book',
        holdingKind: 'digital',
        platformOrFormat: 'Calibre EPUB',
      },
    ]);
  });

  it('throws clear ImporterError for empty, missing, or invalid paths', () => {
    expect(() => importCalibreLibrary('   ')).toThrow(ImporterError);

    const missing = path.join(createTempDir('calibre-missing-'), 'does-not-exist');
    try {
      importCalibreLibrary(missing);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ImporterError);
      expect((err as ImporterError).statusCode).toBe(404);
    }

    const emptyDir = createTempDir('calibre-empty-');
    try {
      importCalibreLibrary(emptyDir);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ImporterError);
      expect((err as ImporterError).statusCode).toBe(404);
    }

    const badFileDir = createTempDir('calibre-bad-');
    const badFile = path.join(badFileDir, 'metadata.db');
    writeFileSync(badFile, 'not a sqlite database');
    try {
      importCalibreLibrary(badFile);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ImporterError);
      expect((err as ImporterError).statusCode).toBe(400);
    }
  });
});

describe('groupTracksIntoAlbums', () => {
  it('groups tracks by normalized (albumArtist, album), sorts tracklists, and formats durations', () => {
    const albums = groupTracksIntoAlbums([
      {
        filePath: '/music/daft/03.mp3',
        title: 'Giorgio by Moroder',
        artist: 'Daft Punk',
        album: 'Random Access Memories',
        year: 2013,
        trackNumber: 3,
        durationSeconds: 544,
      },
      {
        filePath: '/music/daft/01.mp3',
        title: 'Give Life Back to Music',
        artist: 'Daft Punk feat. Nile Rodgers',
        albumArtist: 'Daft Punk',
        album: 'random access memories',
        year: 2013,
        trackNumber: 1,
        durationSeconds: 274,
      },
      {
        filePath: '/music/daft/bonus.mp3',
        title: 'Bonus Track',
        artist: 'Daft Punk',
        albumArtist: 'Daft Punk',
        album: 'Random Access Memories',
        durationSeconds: 185,
      },
      {
        filePath: '/music/radiohead/01.mp3',
        title: '15 Step',
        artist: 'Radiohead',
        album: 'In Rainbows',
        year: 2007,
        trackNumber: 1,
        durationSeconds: 237,
      },
    ]);

    expect(albums).toHaveLength(2);

    const inRainbows = albums[0];
    expect(inRainbows).toMatchObject({
      mediaType: 'music',
      title: 'In Rainbows',
      subtitle: 'Radiohead',
      year: 2007,
      holdingKind: 'digital',
      platformOrFormat: 'Local MP3',
      trackCount: 1,
      tracks: [{ trackNumber: 1, title: '15 Step', duration: '3:57' }],
    });

    const ram = albums[1];
    expect(ram).toMatchObject({
      mediaType: 'music',
      title: 'Random Access Memories',
      subtitle: 'Daft Punk',
      year: 2013,
      holdingKind: 'digital',
      platformOrFormat: 'Local MP3',
      trackCount: 3,
    });
    expect(ram.tracks).toEqual([
      { trackNumber: 1, title: 'Give Life Back to Music', duration: '4:34' },
      { trackNumber: 3, title: 'Giorgio by Moroder', duration: '9:04' },
      { trackNumber: 3, title: 'Bonus Track', duration: '3:05' },
    ]);
  });
});

describe('importMp3Folder', () => {
  it('recursively scans MP3 files, reads ID3 tags, and groups them into Albums', async () => {
    const root = createTempDir('mp3-fixture-');
    const albumDir = path.join(root, 'Daft Punk', 'Discovery');
    mkdirSync(albumDir, { recursive: true });

    writeFileSync(
      path.join(albumDir, '02 - Aerodynamic.mp3'),
      createMinimalMp3WithId3({
        title: 'Aerodynamic',
        artist: 'Daft Punk',
        albumArtist: 'Daft Punk',
        album: 'Discovery',
        year: '2001',
        track: '2/14',
      }),
    );
    writeFileSync(
      path.join(albumDir, '01 - One More Time.mp3'),
      createMinimalMp3WithId3({
        title: 'One More Time',
        artist: 'Daft Punk',
        albumArtist: 'Daft Punk',
        album: 'Discovery',
        year: '2001',
        track: '1/14',
      }),
    );
    // Non-MP3 file should be ignored
    writeFileSync(path.join(albumDir, 'cover.txt'), 'ignore me');

    const albums = await importMp3Folder(root);
    expect(albums).toHaveLength(1);
    expect(albums[0]).toMatchObject({
      mediaType: 'music',
      title: 'Discovery',
      subtitle: 'Daft Punk',
      year: 2001,
      holdingKind: 'digital',
      platformOrFormat: 'Local MP3',
      trackCount: 2,
    });
    expect(albums[0].tracks?.map((t) => t.title)).toEqual(['One More Time', 'Aerodynamic']);
    expect(albums[0].tracks?.map((t) => t.trackNumber)).toEqual([1, 2]);
  });

  it('throws ImporterError for empty, missing, or non-directory paths', async () => {
    await expect(importMp3Folder('')).rejects.toMatchObject({ statusCode: 400 });

    const missing = path.join(createTempDir('mp3-missing-'), 'nope');
    await expect(importMp3Folder(missing)).rejects.toMatchObject({ statusCode: 404 });

    const fileDir = createTempDir('mp3-file-');
    const filePath = path.join(fileDir, 'track.mp3');
    writeFileSync(filePath, 'dummy');
    await expect(importMp3Folder(filePath)).rejects.toMatchObject({ statusCode: 400 });
  });
});
