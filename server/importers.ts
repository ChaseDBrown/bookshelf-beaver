import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseFile } from 'music-metadata';
import type { HoldingKind, MediaType, Track } from '../src/domain/types';

export class ImporterError extends Error {
  readonly statusCode: 400 | 404;

  constructor(statusCode: 400 | 404, message: string) {
    super(message);
    this.name = 'ImporterError';
    this.statusCode = statusCode;
  }
}

export interface ImportCandidate {
  mediaType: MediaType;
  title: string;
  subtitle?: string;
  year?: number;
  creators?: string[];
  publisher?: string;
  isbn?: string;
  holdingKind: HoldingKind;
  platformOrFormat: string;
  notes?: string;
  trackCount?: number;
  tracks?: Track[];
}

export interface ExtractedMp3Track {
  filePath: string;
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  year?: number;
  trackNumber?: number;
  durationSeconds?: number;
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function formatDuration(seconds?: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const totalSeconds = Math.round(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function parseCalibreYear(pubdate: unknown): number | undefined {
  if (typeof pubdate !== 'string') return undefined;
  const match = pubdate.trim().match(/^(\d{4})/);
  if (!match) return undefined;
  const year = Number(match[1]);
  // Calibre uses 0101-01-01 as its "no publication date" sentinel.
  if (!Number.isFinite(year) || year < 1000) return undefined;
  return year;
}

function getTableNames(db: DatabaseSync): Set<string> {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all() as unknown as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function getColumnNames(db: DatabaseSync, tableName: string): Set<string> {
  const rows = db
    .prepare(`PRAGMA table_info(${tableName})`)
    .all() as unknown as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function resolveCalibreDbPath(inputPath: string): string {
  if (typeof inputPath !== 'string' || !inputPath.trim()) {
    throw new ImporterError(400, 'A Calibre library folder or metadata.db path is required.');
  }

  const resolved = path.resolve(inputPath.trim());
  let stats;
  try {
    stats = statSync(resolved);
  } catch {
    throw new ImporterError(404, `Calibre path not found: ${resolved}`);
  }

  if (stats.isDirectory()) {
    const dbPath = path.join(resolved, 'metadata.db');
    try {
      const dbStats = statSync(dbPath);
      if (!dbStats.isFile()) {
        throw new ImporterError(404, `metadata.db is not a file: ${dbPath}`);
      }
    } catch (err) {
      if (err instanceof ImporterError) throw err;
      throw new ImporterError(404, `Could not find metadata.db in folder: ${resolved}`);
    }
    return dbPath;
  }

  if (!stats.isFile()) {
    throw new ImporterError(400, `Path is not a file or directory: ${resolved}`);
  }

  return resolved;
}

export function importCalibreLibrary(inputPath: string): ImportCandidate[] {
  const dbPath = resolveCalibreDbPath(inputPath);

  let db: DatabaseSync | undefined;
  try {
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ImporterError(400, `Failed to open Calibre SQLite database: ${msg}`);
    }

    let tables: Set<string>;
    try {
      tables = getTableNames(db);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ImporterError(400, `Invalid SQLite database file: ${msg}`);
    }

    if (!tables.has('books')) {
      throw new ImporterError(
        400,
        'Invalid Calibre metadata.db: missing required "books" table.',
      );
    }

    const bookCols = getColumnNames(db, 'books');
    if (!bookCols.has('id') || !bookCols.has('title')) {
      throw new ImporterError(
        400,
        'Invalid Calibre metadata.db: "books" table must contain "id" and "title" columns.',
      );
    }

    const selectCols = ['id', 'title'];
    if (bookCols.has('pubdate')) selectCols.push('pubdate');
    if (bookCols.has('path')) selectCols.push('path');
    if (bookCols.has('isbn')) selectCols.push('isbn');
    if (bookCols.has('author_sort')) selectCols.push('author_sort');

    const bookRows = db
      .prepare(`SELECT ${selectCols.join(', ')} FROM books ORDER BY title COLLATE NOCASE ASC, id ASC`)
      .all() as unknown as Array<{
      id: number;
      title: string;
      pubdate?: string | null;
      path?: string | null;
      isbn?: string | null;
      author_sort?: string | null;
    }>;

    // Authors
    const authorsByBook = new Map<number, string[]>();
    if (tables.has('authors') && tables.has('books_authors_link')) {
      const linkCols = getColumnNames(db, 'books_authors_link');
      const orderBy = linkCols.has('id') ? 'ORDER BY l.id ASC' : '';
      const authorRows = db
        .prepare(
          `SELECT l.book AS book_id, a.name AS name
           FROM books_authors_link l
           JOIN authors a ON a.id = l.author
           ${orderBy}`,
        )
        .all() as unknown as Array<{ book_id: number; name: string }>;

      for (const row of authorRows) {
        const cleanName = row.name?.trim();
        if (!cleanName) continue;
        const list = authorsByBook.get(row.book_id) ?? [];
        list.push(cleanName);
        authorsByBook.set(row.book_id, list);
      }
    }

    // Publishers
    const publisherByBook = new Map<number, string>();
    if (tables.has('publishers') && tables.has('books_publishers_link')) {
      const pubRows = db
        .prepare(
          `SELECT l.book AS book_id, p.name AS name
           FROM books_publishers_link l
           JOIN publishers p ON p.id = l.publisher`,
        )
        .all() as unknown as Array<{ book_id: number; name: string }>;

      for (const row of pubRows) {
        const cleanName = row.name?.trim();
        if (cleanName && !publisherByBook.has(row.book_id)) {
          publisherByBook.set(row.book_id, cleanName);
        }
      }
    }

    // ISBN identifiers
    const isbnByBook = new Map<number, string>();
    if (tables.has('identifiers')) {
      const idRows = db
        .prepare("SELECT book AS book_id, val FROM identifiers WHERE LOWER(type) = 'isbn'")
        .all() as unknown as Array<{ book_id: number; val: string }>;

      for (const row of idRows) {
        const cleanIsbn = row.val?.trim();
        if (cleanIsbn && !isbnByBook.has(row.book_id)) {
          isbnByBook.set(row.book_id, cleanIsbn);
        }
      }
    }

    // Formats from data table
    const formatsByBook = new Map<number, string[]>();
    if (tables.has('data')) {
      const dataRows = db
        .prepare('SELECT book AS book_id, format FROM data')
        .all() as unknown as Array<{ book_id: number; format: string }>;

      for (const row of dataRows) {
        const fmt = row.format?.trim().toUpperCase();
        if (!fmt) continue;
        const list = formatsByBook.get(row.book_id) ?? [];
        if (!list.includes(fmt)) list.push(fmt);
        formatsByBook.set(row.book_id, list);
      }
    }

    return bookRows
      .filter((row) => typeof row.title === 'string' && row.title.trim().length > 0)
      .map((row) => {
        const title = row.title.trim();
        const authors = authorsByBook.get(row.id) ?? [];
        const fallbackAuthor = row.author_sort?.trim();
        const creators =
          authors.length > 0 ? authors : fallbackAuthor ? [fallbackAuthor] : undefined;
        const publisher = publisherByBook.get(row.id);
        const isbn =
          isbnByBook.get(row.id) ??
          (row.isbn && row.isbn.trim() ? row.isbn.trim() : undefined);
        const year = parseCalibreYear(row.pubdate);
        const formats = formatsByBook.get(row.id) ?? [];
        const hasEpub = formats.includes('EPUB');
        const platformOrFormat =
          hasEpub || formats.length === 0 ? 'Calibre EPUB' : `Calibre ${formats[0]}`;

        const noteParts: string[] = [];
        if (row.path?.trim()) {
          noteParts.push(`Calibre/${row.path.trim()}`);
        }
        if (formats.length > 0) {
          noteParts.push(`Formats: ${formats.join(', ')}`);
        }

        const candidate: ImportCandidate = {
          mediaType: 'book',
          title,
          holdingKind: 'digital',
          platformOrFormat,
        };
        if (creators && creators.length > 0) {
          candidate.creators = creators;
          candidate.subtitle = creators.join(', ');
        }
        if (year !== undefined) candidate.year = year;
        if (publisher) candidate.publisher = publisher;
        if (isbn) candidate.isbn = isbn;
        if (noteParts.length > 0) candidate.notes = noteParts.join(' · ');
        return candidate;
      });
  } finally {
    db?.close();
  }
}

export function groupTracksIntoAlbums(tracks: ExtractedMp3Track[]): ImportCandidate[] {
  interface AlbumGroup {
    artist: string;
    hasAlbumArtist: boolean;
    album: string;
    years: number[];
    tracks: ExtractedMp3Track[];
  }

  const groups = new Map<string, AlbumGroup>();

  for (const track of tracks) {
    const albumArtist = track.albumArtist?.trim();
    const trackArtist = track.artist?.trim();
    const effectiveArtist = albumArtist || trackArtist || 'Unknown Artist';
    const albumName = track.album?.trim() || 'Unknown Album';
    const key = `${normalizeKey(effectiveArtist)}::${normalizeKey(albumName)}`;

    let group = groups.get(key);
    if (!group) {
      group = {
        artist: effectiveArtist,
        hasAlbumArtist: Boolean(albumArtist),
        album: albumName,
        years: [],
        tracks: [],
      };
      groups.set(key, group);
    } else if (albumArtist && !group.hasAlbumArtist) {
      group.artist = albumArtist;
      group.hasAlbumArtist = true;
    }

    if (typeof track.year === 'number' && Number.isFinite(track.year) && track.year > 0) {
      group.years.push(track.year);
    }
    group.tracks.push(track);
  }

  const candidates: ImportCandidate[] = [];

  for (const group of groups.values()) {
    const sorted = [...group.tracks].sort((a, b) => {
      const aHasNum = typeof a.trackNumber === 'number' && Number.isFinite(a.trackNumber) && a.trackNumber > 0;
      const bHasNum = typeof b.trackNumber === 'number' && Number.isFinite(b.trackNumber) && b.trackNumber > 0;
      if (aHasNum && bHasNum && a.trackNumber !== b.trackNumber) {
        return a.trackNumber! - b.trackNumber!;
      }
      if (aHasNum && !bHasNum) return -1;
      if (!aHasNum && bHasNum) return 1;

      const aLabel = a.title?.trim() || path.basename(a.filePath, path.extname(a.filePath));
      const bLabel = b.title?.trim() || path.basename(b.filePath, path.extname(b.filePath));
      return aLabel.localeCompare(bLabel);
    });

    const orderedTracklist: Track[] = sorted.map((t, index) => ({
      trackNumber:
        typeof t.trackNumber === 'number' && Number.isFinite(t.trackNumber) && t.trackNumber > 0
          ? t.trackNumber
          : index + 1,
      title: t.title?.trim() || path.basename(t.filePath, path.extname(t.filePath)),
      duration: formatDuration(t.durationSeconds),
    }));

    const albumYear = group.years.length > 0 ? group.years[0] : undefined;
    const candidate: ImportCandidate = {
      mediaType: 'music',
      title: group.album,
      subtitle: group.artist,
      creators: [group.artist],
      holdingKind: 'digital',
      platformOrFormat: 'Local MP3',
      trackCount: orderedTracklist.length,
      tracks: orderedTracklist,
      notes: `${orderedTracklist.length} MP3 track${orderedTracklist.length === 1 ? '' : 's'}`,
    };
    if (albumYear !== undefined) {
      candidate.year = albumYear;
    }
    candidates.push(candidate);
  }

  candidates.sort((a, b) => {
    const titleCmp = a.title.localeCompare(b.title);
    if (titleCmp !== 0) return titleCmp;
    return (a.subtitle ?? '').localeCompare(b.subtitle ?? '');
  });

  return candidates;
}

function collectMp3FilesRecursive(dirPath: string): string[] {
  const results: string[] = [];
  const entries = readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMp3FilesRecursive(fullPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp3')) {
      results.push(fullPath);
    }
  }
  return results;
}

export async function importMp3Folder(folderPath: string): Promise<ImportCandidate[]> {
  if (typeof folderPath !== 'string' || !folderPath.trim()) {
    throw new ImporterError(400, 'An MP3 folder path is required.');
  }

  const resolved = path.resolve(folderPath.trim());
  let stats;
  try {
    stats = statSync(resolved);
  } catch {
    throw new ImporterError(404, `MP3 folder not found: ${resolved}`);
  }

  if (!stats.isDirectory()) {
    throw new ImporterError(400, `MP3 path is not a directory: ${resolved}`);
  }

  const mp3Files = collectMp3FilesRecursive(resolved).sort((a, b) => a.localeCompare(b));
  const extracted: ExtractedMp3Track[] = [];

  for (const filePath of mp3Files) {
    const fallbackTitle = path.basename(filePath, path.extname(filePath));
    const parentName = path.basename(path.dirname(filePath));
    try {
      const metadata = await parseFile(filePath, { duration: true });
      const { common, format } = metadata;
      extracted.push({
        filePath,
        title: common.title?.trim() || fallbackTitle,
        artist: common.artist?.trim(),
        albumArtist: common.albumArtist?.trim(),
        album: common.album?.trim() || parentName || 'Unknown Album',
        year: common.year,
        trackNumber: common.trackNumber,
        durationSeconds: format.duration,
      });
    } catch {
      extracted.push({
        filePath,
        title: fallbackTitle,
        album: parentName || 'Unknown Album',
      });
    }
  }

  return groupTracksIntoAlbums(extracted);
}
