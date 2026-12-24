import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readCollectionFromDatabase, type CollectionState } from './db';

export const MAX_BACKUP_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const SQLITE_MAGIC_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
export const REQUIRED_BACKUP_TABLES = [
  'titles',
  'holdings',
  'lists',
  'shelves',
  'title_lists',
] as const;

export class BackupError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = 'BackupError';
    this.statusCode = statusCode;
  }
}

export interface BackupCounts {
  titles: number;
  holdings: number;
  lists: number;
  shelves: number;
}

export interface BackupPreview {
  counts: BackupCounts;
  sizeBytes: number;
}

export interface ValidatedBackup extends BackupPreview {
  collection: CollectionState;
}

export function formatBackupTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd}-${hh}${min}${ss}`;
}

export function buildBackupFilename(date: Date = new Date()): string {
  return `bookshelf-beaver-backup-${formatBackupTimestamp(date)}.sqlite`;
}

export function buildSafetySnapshotFilename(date: Date = new Date()): string {
  return `pre-restore-${formatBackupTimestamp(date)}.sqlite`;
}

export function validateBackupBuffer(buffer: Buffer): ValidatedBackup {
  if (!buffer || buffer.byteLength === 0) {
    throw new BackupError('Backup file is empty.', 400);
  }
  if (buffer.byteLength > MAX_BACKUP_SIZE_BYTES) {
    throw new BackupError('Backup file exceeds the 50 MB maximum size limit.', 413);
  }
  if (
    buffer.byteLength < SQLITE_MAGIC_HEADER.byteLength ||
    !buffer.subarray(0, SQLITE_MAGIC_HEADER.byteLength).equals(SQLITE_MAGIC_HEADER)
  ) {
    throw new BackupError('File is not a valid SQLite database.', 400);
  }

  const tempDir = mkdtempSync(path.join(tmpdir(), 'bb-validate-'));
  const tempFile = path.join(tempDir, 'candidate.sqlite');
  let candidateDb: DatabaseSync | null = null;
  try {
    writeFileSync(tempFile, buffer);
    try {
      candidateDb = new DatabaseSync(tempFile, { readOnly: true });
    } catch {
      throw new BackupError('SQLite database file is corrupted or unreadable.', 400);
    }

    let integrityRow: { integrity_check?: string } | undefined;
    try {
      integrityRow = candidateDb
        .prepare('PRAGMA integrity_check;')
        .get() as { integrity_check?: string } | undefined;
    } catch {
      throw new BackupError('SQLite database failed integrity check (corrupted file).', 400);
    }

    if (!integrityRow || integrityRow.integrity_check !== 'ok') {
      throw new BackupError('SQLite database failed integrity check (corrupted file).', 400);
    }

    const tableRows = candidateDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const existingTables = new Set(tableRows.map((r) => r.name));
    const missingTables = REQUIRED_BACKUP_TABLES.filter((t) => !existingTables.has(t));
    if (missingTables.length > 0) {
      throw new BackupError(
        `Backup database is missing required table(s): ${missingTables.join(', ')}.`,
        400,
      );
    }

    let collection: CollectionState;
    try {
      collection = readCollectionFromDatabase(candidateDb);
    } catch {
      throw new BackupError('Backup database schema is invalid or corrupted.', 400);
    }

    const holdingsCount = collection.titles.reduce((sum, t) => sum + t.holdings.length, 0);
    return {
      collection,
      counts: {
        titles: collection.titles.length,
        holdings: holdingsCount,
        lists: collection.lists.length,
        shelves: collection.shelves.length,
      },
      sizeBytes: buffer.byteLength,
    };
  } finally {
    if (candidateDb) {
      try {
        candidateDb.close();
      } catch {
        // ignore close errors on invalid files
      }
    }
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function saveSafetySnapshot(repo: {
  databasePath: string;
  exportSnapshotToFile: (targetPath: string) => void;
}): string | null {
  if (!repo.databasePath || repo.databasePath === ':memory:') {
    return null;
  }
  const filename = buildSafetySnapshotFilename();
  const targetPath = path.join(path.dirname(repo.databasePath), filename);
  repo.exportSnapshotToFile(targetPath);
  return filename;
}
