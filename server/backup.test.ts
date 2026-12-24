import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SHELVES, SEED_LISTS, SEED_TITLES } from '../src/data/seed';
import type { List, Title } from '../src/domain/types';
import { buildApp } from './app';
import { MAX_BACKUP_SIZE_BYTES } from './backup';
import { createDatabase } from './db';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Local Backup export (#14)', () => {
  it('exports a consistent timestamped .sqlite snapshot matching live collection', async () => {
    const dir = makeTempDir('bb-backup-export-');
    const dbPath = path.join(dir, 'live.sqlite');
    const app = buildApp({ databasePath: dbPath });

    try {
      const res = await app.inject({ method: 'GET', url: '/api/backup/export' });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('application/x-sqlite3');
      expect(res.headers['content-disposition']).toMatch(
        /^attachment; filename="bookshelf-beaver-backup-\d{4}-\d{2}-\d{2}-\d{6}\.sqlite"$/,
      );

      const snapshotPath = path.join(dir, 'exported.sqlite');
      writeFileSync(snapshotPath, res.rawPayload);

      const exportedRepo = createDatabase(snapshotPath);
      try {
        const snapshot = exportedRepo.getCollection();
        expect(snapshot.titles).toEqual(SEED_TITLES);
        expect(snapshot.lists).toEqual(SEED_LISTS);
        expect(snapshot.shelves).toEqual(DEFAULT_SHELVES);
      } finally {
        exportedRepo.close();
      }
    } finally {
      await app.close();
    }
  });

  it('exports consistent snapshots from an in-memory database too', async () => {
    const app = buildApp({ databasePath: ':memory:' });
    const dir = makeTempDir('bb-backup-mem-');
    try {
      const res = await app.inject({ method: 'GET', url: '/api/backup/export' });
      expect(res.statusCode).toBe(200);
      const snapshotPath = path.join(dir, 'mem.sqlite');
      writeFileSync(snapshotPath, res.rawPayload);

      const raw = new DatabaseSync(snapshotPath, { readOnly: true });
      try {
        const count = (raw.prepare('SELECT COUNT(*) AS c FROM titles').get() as { c: number }).c;
        expect(count).toBe(SEED_TITLES.length);
      } finally {
        raw.close();
      }
    } finally {
      await app.close();
    }
  });
});

describe('Local Backup restore with validation, preview, and Safety Snapshot (#15)', () => {
  function makeValidBackupBuffer(dir: string): {
    buffer: Buffer;
    titles: Title[];
    lists: List[];
    shelves: string[];
  } {
    const srcPath = path.join(dir, 'source.sqlite');
    const srcRepo = createDatabase(srcPath);
    const customTitle: Title = {
      ...structuredClone(SEED_TITLES[0]),
      id: 'title-restored-1',
      title: 'Restored Movie',
    };
    const customList: List = {
      id: 'list-restored',
      name: 'Restored List',
      color: '#4ea88a',
    };
    const customShelves = ['Garage Shelf', 'Den Cabinet'];
    srcRepo.replaceTitles([customTitle]);
    srcRepo.replaceLists([customList]);
    srcRepo.replaceShelves(customShelves);
    const buffer = srcRepo.exportSnapshotBuffer();
    srcRepo.close();
    return { buffer, titles: [customTitle], lists: [customList], shelves: customShelves };
  }

  it('rejects non-SQLite files, corrupted databases, missing tables, and oversized files without mutating live data', async () => {
    const dir = makeTempDir('bb-restore-invalid-');
    const dbPath = path.join(dir, 'live.sqlite');
    const app = buildApp({ databasePath: dbPath });

    try {
      // Non-SQLite file
      const nonSqlite = await app.inject({
        method: 'POST',
        url: '/api/backup/restore/inspect',
        headers: { 'content-type': 'application/octet-stream' },
        payload: Buffer.from('this is definitely not a sqlite database'),
      });
      expect(nonSqlite.statusCode).toBe(400);
      expect(nonSqlite.json().error).toMatch(/sqlite/i);

      // Corrupted SQLite file (valid magic header, garbage body)
      const corrupt = Buffer.alloc(4096);
      Buffer.from('SQLite format 3\0').copy(corrupt, 0);
      const corruptRes = await app.inject({
        method: 'POST',
        url: '/api/backup/restore/inspect',
        headers: { 'content-type': 'application/octet-stream' },
        payload: corrupt,
      });
      expect(corruptRes.statusCode).toBe(400);
      expect(corruptRes.json().error).toMatch(/corrupt|integrity|invalid/i);

      // Valid SQLite file missing required tables
      const incompletePath = path.join(dir, 'incomplete.sqlite');
      const incompleteDb = new DatabaseSync(incompletePath);
      incompleteDb.exec('CREATE TABLE titles (id TEXT PRIMARY KEY);');
      incompleteDb.close();
      const incompleteBuffer = (await import('node:fs')).readFileSync(incompletePath);
      const missingTablesRes = await app.inject({
        method: 'POST',
        url: '/api/backup/restore/inspect',
        headers: { 'content-type': 'application/octet-stream' },
        payload: incompleteBuffer,
      });
      expect(missingTablesRes.statusCode).toBe(400);
      expect(missingTablesRes.json().error).toMatch(/missing required table/i);

      // Oversized file (> 50 MB)
      const oversized = Buffer.alloc(MAX_BACKUP_SIZE_BYTES + 1);
      const oversizedRes = await app.inject({
        method: 'POST',
        url: '/api/backup/restore/inspect',
        headers: { 'content-type': 'application/octet-stream' },
        payload: oversized,
      });
      expect(oversizedRes.statusCode).toBe(413);
      expect(oversizedRes.json().error).toMatch(/50 MB/i);

      // Attempting restore directly with invalid file leaves live DB untouched
      const badRestore = await app.inject({
        method: 'POST',
        url: '/api/backup/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: incompleteBuffer,
      });
      expect(badRestore.statusCode).toBe(400);

      const live = (await app.inject({ method: 'GET', url: '/api/collection' })).json() as {
        titles: Title[];
      };
      expect(live.titles).toEqual(SEED_TITLES);
    } finally {
      await app.close();
    }
  });

  it('returns preview counts on inspect and saves Safety Snapshot before atomically restoring', async () => {
    const dir = makeTempDir('bb-restore-valid-');
    const dbPath = path.join(dir, 'live.sqlite');
    const app = buildApp({ databasePath: dbPath });

    try {
      const backup = makeValidBackupBuffer(dir);
      const expectedHoldings = backup.titles.reduce((sum, t) => sum + t.holdings.length, 0);

      const inspectRes = await app.inject({
        method: 'POST',
        url: '/api/backup/restore/inspect',
        headers: { 'content-type': 'application/octet-stream' },
        payload: backup.buffer,
      });
      expect(inspectRes.statusCode).toBe(200);
      expect(inspectRes.json()).toEqual({
        counts: {
          titles: 1,
          holdings: expectedHoldings,
          lists: 1,
          shelves: 2,
        },
        sizeBytes: backup.buffer.byteLength,
      });

      // Live DB is still untouched after inspect
      const beforeRestore = (await app.inject({ method: 'GET', url: '/api/collection' })).json() as {
        titles: Title[];
      };
      expect(beforeRestore.titles).toEqual(SEED_TITLES);

      // Execute restore
      const restoreRes = await app.inject({
        method: 'POST',
        url: '/api/backup/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: backup.buffer,
      });
      expect(restoreRes.statusCode).toBe(200);
      const body = restoreRes.json() as {
        collection: { titles: Title[]; lists: List[]; shelves: string[] };
        safetySnapshot: string | null;
      };
      expect(body.collection.titles).toEqual(backup.titles);
      expect(body.collection.lists).toEqual(backup.lists);
      expect(body.collection.shelves).toEqual(backup.shelves);
      expect(body.safetySnapshot).toMatch(/^pre-restore-\d{4}-\d{2}-\d{2}-\d{6}\.sqlite$/);

      // Safety Snapshot exists next to live DB and contains previous seed collection
      const safetyPath = path.join(dir, body.safetySnapshot!);
      expect(existsSync(safetyPath)).toBe(true);
      const files = readdirSync(dir);
      expect(files).toContain(body.safetySnapshot);

      const safetyRepo = createDatabase(safetyPath);
      try {
        expect(safetyRepo.getCollection().titles).toEqual(SEED_TITLES);
      } finally {
        safetyRepo.close();
      }

      // Live DB now reflects restored collection
      const afterRestore = (await app.inject({ method: 'GET', url: '/api/collection' })).json() as {
        titles: Title[];
        lists: List[];
        shelves: string[];
      };
      expect(afterRestore.titles).toEqual(backup.titles);
      expect(afterRestore.lists).toEqual(backup.lists);
      expect(afterRestore.shelves).toEqual(backup.shelves);
    } finally {
      await app.close();
    }
  });
});
