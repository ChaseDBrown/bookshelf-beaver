import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_LISTS, SEED_TITLES } from '../data/seed';
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupDocument } from '../domain/backup';
import { CollectionService, DEFAULT_SHELVES } from './CollectionService';
import {
  BackupDriveAuthExpiredError,
  BackupService,
  isDriveAuthExpiredError,
} from './BackupService';
import { GoogleDriveService } from './GoogleDriveService';
import { createMemoryIndexedDB } from './testIndexedDb';
import { createMemoryStorage } from './testStorage';

function makeJsonFile(content: string, name = 'backup.json'): File {
  return new File([content], name, { type: 'application/json' });
}

describe('BackupService (local JSON & Safety Snapshot)', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', createMemoryIndexedDB());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exports a versioned JSON Backup excluding settings and API keys', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await CollectionService.loadAll();

    const { blob, filename } = await BackupService.downloadLocalBackup();
    const raw = await blob.text();
    const parsed = JSON.parse(raw) as BackupDocument;

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(filename).toMatch(/^bookshelf-beaver-backup-.*\.json$/);
    expect(parsed.format).toBe(BACKUP_FORMAT);
    expect(parsed.version).toBe(BACKUP_VERSION);
    expect(parsed.createdAt).toBeTruthy();
    expect(parsed.collection.titles).toEqual(SEED_TITLES);
    expect(parsed.collection.lists).toEqual(SEED_LISTS);
    expect(parsed.collection.shelves).toEqual(DEFAULT_SHELVES);
    expect(raw).not.toContain('tmdbApiKey');
    expect(raw).not.toContain('googleClientId');
  });

  it('inspects a valid Backup file and returns accurate summary counts', async () => {
    await CollectionService.loadAll();
    const { blob } = await BackupService.downloadLocalBackup();
    const file = new File([await blob.text()], 'valid.json', { type: 'application/json' });

    const preview = await BackupService.inspectLocalBackup(file);

    const expectedHoldings = SEED_TITLES.reduce((sum, t) => sum + t.holdings.length, 0);
    expect(preview.counts).toEqual({
      titles: SEED_TITLES.length,
      holdings: expectedHoldings,
      lists: SEED_LISTS.length,
      shelves: DEFAULT_SHELVES.length,
    });
    expect(preview.sizeBytes).toBeGreaterThan(0);
    expect(preview.createdAt).toBeTruthy();
  });

  it('rejects invalid JSON, unsupported versions, and legacy .sqlite files', async () => {
    await expect(
      BackupService.inspectLocalBackup(makeJsonFile('{bad json', 'broken.json')),
    ).rejects.toThrow(/valid JSON/i);

    const sqliteBytes = new TextEncoder().encode('SQLite format 3\0some bytes');
    const sqliteFile = new File([sqliteBytes], 'legacy.sqlite', {
      type: 'application/x-sqlite3',
    });
    await expect(BackupService.inspectLocalBackup(sqliteFile)).rejects.toThrow(/SQLite/i);

    const wrongVersion = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 99,
      createdAt: new Date().toISOString(),
      collection: { titles: [], lists: [], shelves: [] },
    });
    await expect(
      BackupService.inspectLocalBackup(makeJsonFile(wrongVersion, 'v99.json')),
    ).rejects.toThrow(/version/i);

    const missingCollection = JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
    });
    await expect(
      BackupService.inspectLocalBackup(makeJsonFile(missingCollection, 'bad-shape.json')),
    ).rejects.toThrow(/collection/i);
  });

  it('captures only the latest Safety Snapshot before restoring and allows downloading/restoring it', async () => {
    await CollectionService.loadAll();
    expect(await BackupService.getLatestSafetySnapshot()).toBeNull();

    const firstBackup: BackupDocument = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: '2026-01-01T00:00:00.000Z',
      collection: {
        titles: [structuredClone(SEED_TITLES[0])],
        lists: [{ id: 'list-one', name: 'Only One', color: '#123456' }],
        shelves: ['Shelf One'],
      },
    };

    const result1 = await BackupService.restoreLocalBackup(
      makeJsonFile(JSON.stringify(firstBackup), 'first.json'),
    );
    expect(result1.counts).toEqual({
      titles: 1,
      holdings: SEED_TITLES[0].holdings.length,
      lists: 1,
      shelves: 1,
    });
    expect(result1.safetySnapshot).toBeTruthy();

    const snap1 = await BackupService.getLatestSafetySnapshot();
    expect(snap1?.counts.titles).toBe(SEED_TITLES.length);

    // Second restore overwrites the single latest Safety Snapshot with firstBackup's state
    const secondBackup: BackupDocument = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: '2026-02-01T00:00:00.000Z',
      collection: {
        titles: [],
        lists: [],
        shelves: [],
      },
    };
    await BackupService.restoreLocalBackup(
      makeJsonFile(JSON.stringify(secondBackup), 'second.json'),
    );

    const snap2 = await BackupService.getLatestSafetySnapshot();
    expect(snap2?.counts.titles).toBe(1);
    expect(snap2?.counts.shelves).toBe(1);

    // Download safety snapshot
    const downloaded = await BackupService.downloadSafetySnapshot();
    expect(downloaded.filename).toMatch(/safety-snapshot.*\.json$/);
    const snapDoc = JSON.parse(await downloaded.blob.text()) as BackupDocument;
    expect(snapDoc.collection.shelves).toEqual(['Shelf One']);

    // Restore safety snapshot brings back firstBackup's state
    const recovered = await BackupService.restoreSafetySnapshot();
    expect(recovered.collection.titles).toHaveLength(1);
    expect(recovered.collection.shelves).toEqual(['Shelf One']);
    expect((await CollectionService.loadAll()).shelves).toEqual(['Shelf One']);
  });
});

describe('BackupService (Google Drive restore & auth-expiry seam)', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', createMemoryIndexedDB());
    vi.stubGlobal('localStorage', createMemoryStorage());
    GoogleDriveService.setTokenForTest(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    GoogleDriveService.setTokenForTest(null);
  });

  it('captures a Safety Snapshot before replacing the collection during a Drive Restore', async () => {
    await CollectionService.loadAll();
    GoogleDriveService.setTokenForTest({
      accessToken: 'tok-valid',
      expiresAt: Date.now() + 60_000,
    });

    const driveBackup: BackupDocument = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: '2026-03-01T00:00:00.000Z',
      collection: {
        titles: [structuredClone(SEED_TITLES[0])],
        lists: [{ id: 'list-drive', name: 'Drive List', color: '#654321' }],
        shelves: ['Drive Shelf'],
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify(driveBackup), { status: 200 }),
      ),
    );

    const originalReplace = CollectionService.replaceCollection.bind(CollectionService);
    const observed: { snapshot: Awaited<ReturnType<typeof BackupService.getLatestSafetySnapshot>> } = {
      snapshot: null,
    };
    vi.spyOn(CollectionService, 'replaceCollection').mockImplementation(async (next) => {
      observed.snapshot = await BackupService.getLatestSafetySnapshot();
      return originalReplace(next);
    });

    const result = await BackupService.restoreDriveBackup('drive-file-1');

    expect(observed.snapshot).not.toBeNull();
    expect(observed.snapshot?.counts.titles).toBe(SEED_TITLES.length);
    expect(result.safetySnapshot).toMatch(/^safety-snapshot-.*\.json$/);
    expect(result.counts).toEqual({
      titles: 1,
      holdings: SEED_TITLES[0].holdings.length,
      lists: 1,
      shelves: 1,
    });
    expect((await CollectionService.loadAll()).shelves).toEqual(['Drive Shelf']);
  });

  it('does not create a Safety Snapshot or mutate the collection when a Drive Backup is invalid', async () => {
    await CollectionService.loadAll();
    GoogleDriveService.setTokenForTest({
      accessToken: 'tok-valid',
      expiresAt: Date.now() + 60_000,
    });

    const replaceSpy = vi.spyOn(CollectionService, 'replaceCollection');
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('{not json', { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              format: BACKUP_FORMAT,
              version: 99,
              createdAt: '2026-03-01T00:00:00.000Z',
              collection: { titles: [], lists: [], shelves: [] },
            }),
            { status: 200 },
          ),
        ),
    );

    await expect(BackupService.restoreDriveBackup('bad-json')).rejects.toThrow(/valid JSON/i);
    await expect(BackupService.restoreDriveBackup('bad-version')).rejects.toThrow(/version/i);

    expect(replaceSpy).not.toHaveBeenCalled();
    expect(await BackupService.getLatestSafetySnapshot()).toBeNull();
    expect((await CollectionService.loadAll()).shelves).toEqual(DEFAULT_SHELVES);
  });

  it('normalizes Google Drive auth-expiry errors across the BackupService seam', async () => {
    GoogleDriveService.setTokenForTest({
      accessToken: 'expired-tok',
      expiresAt: Date.now() - 1000,
    });

    let caughtExpired: unknown;
    try {
      await BackupService.listDriveFolders('root');
    } catch (err) {
      caughtExpired = err;
    }
    expect(caughtExpired).toBeInstanceOf(BackupDriveAuthExpiredError);
    expect(isDriveAuthExpiredError(caughtExpired)).toBe(true);

    // 401 response during Drive Restore
    GoogleDriveService.setTokenForTest({
      accessToken: 'revoked-tok',
      expiresAt: Date.now() + 60_000,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('Unauthorized', { status: 401 })),
    );

    let caught401: unknown;
    try {
      await BackupService.restoreDriveBackup('drive-file-401');
    } catch (err) {
      caught401 = err;
    }
    expect(caught401).toBeInstanceOf(BackupDriveAuthExpiredError);
    expect(isDriveAuthExpiredError(caught401)).toBe(true);

    // Non-auth errors are not normalized to auth-expiry
    GoogleDriveService.setTokenForTest({
      accessToken: 'valid-tok',
      expiresAt: Date.now() + 60_000,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Server error' } }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    let caught500: unknown;
    try {
      await BackupService.listDriveFolders('root');
    } catch (err) {
      caught500 = err;
    }
    expect(caught500).toBeInstanceOf(Error);
    expect(isDriveAuthExpiredError(caught500)).toBe(false);
    expect(isDriveAuthExpiredError(new Error('other'))).toBe(false);
  });
});
