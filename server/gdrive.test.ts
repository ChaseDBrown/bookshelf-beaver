import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SEED_TITLES } from '../src/data/seed';
import type { List, Title } from '../src/domain/types';
import { buildApp } from './app';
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

describe('Google Drive OAuth (#16)', () => {
  it('reports unconfigured status and returns 503 for Drive endpoints when env vars are missing', async () => {
    const app = buildApp({
      databasePath: ':memory:',
      googleDrive: {
        config: { clientId: undefined, clientSecret: undefined, redirectUri: undefined },
      },
    });
    try {
      const statusRes = await app.inject({ method: 'GET', url: '/api/gdrive/status' });
      expect(statusRes.statusCode).toBe(200);
      expect(statusRes.json()).toEqual({
        configured: false,
        connected: false,
        missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      });

      const authRes = await app.inject({ method: 'GET', url: '/api/gdrive/auth-url' });
      expect(authRes.statusCode).toBe(503);
      expect(authRes.json().error).toContain('GOOGLE_CLIENT_ID');

      const foldersRes = await app.inject({ method: 'GET', url: '/api/gdrive/folders' });
      expect(foldersRes.statusCode).toBe(503);
    } finally {
      await app.close();
    }
  });

  it('handles OAuth state/callback, persists tokens, refreshes expired tokens, and disconnects', async () => {
    const dir = makeTempDir('bb-gdrive-oauth-');
    const credentialsPath = path.join(dir, 'gdrive-credentials.json');
    let now = 1_700_000_000_000;
    const calls: string[] = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);

      if (url === 'https://oauth2.googleapis.com/token') {
        const body = String(init?.body ?? '');
        if (body.includes('grant_type=authorization_code')) {
          return new Response(
            JSON.stringify({
              access_token: 'access-token-1',
              refresh_token: 'refresh-token-1',
              expires_in: 3600,
              token_type: 'Bearer',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (body.includes('grant_type=refresh_token')) {
          return new Response(
            JSON.stringify({
              access_token: 'access-token-2',
              expires_in: 3600,
              token_type: 'Bearer',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
      }

      if (url.includes('https://www.googleapis.com/drive/v3/about')) {
        return new Response(
          JSON.stringify({ user: { emailAddress: 'reader@example.com' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('https://www.googleapis.com/drive/v3/files')) {
        const authHeader = new Headers(init?.headers).get('Authorization');
        expect(authHeader).toBe('Bearer access-token-2');
        return new Response(JSON.stringify({ files: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response('unexpected', { status: 500 });
    };

    const app = buildApp({
      databasePath: path.join(dir, 'live.sqlite'),
      googleDrive: {
        config: {
          clientId: 'test-client-id',
          clientSecret: 'test-client-secret',
          redirectUri: 'http://127.0.0.1:3001/api/gdrive/callback',
        },
        credentialsPath,
        fetchImpl,
        now: () => now,
      },
    });

    try {
      const authUrlRes = await app.inject({ method: 'GET', url: '/api/gdrive/auth-url' });
      expect(authUrlRes.statusCode).toBe(200);
      const { url } = authUrlRes.json() as { url: string };
      const parsed = new URL(url);
      expect(parsed.origin).toBe('https://accounts.google.com');
      expect(parsed.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive');
      expect(parsed.searchParams.get('access_type')).toBe('offline');
      const state = parsed.searchParams.get('state');
      expect(state).toBeTruthy();

      // Bad state is rejected
      const badStateRes = await app.inject({
        method: 'GET',
        url: '/api/gdrive/callback?code=abc&state=wrong-state',
      });
      expect(badStateRes.statusCode).toBe(400);

      // Valid callback persists credentials and stores account email
      const cbRes = await app.inject({
        method: 'GET',
        url: `/api/gdrive/callback?code=auth-code-1&state=${encodeURIComponent(state!)}`,
      });
      expect(cbRes.statusCode).toBe(200);
      expect(existsSync(credentialsPath)).toBe(true);
      const persisted = JSON.parse(readFileSync(credentialsPath, 'utf8'));
      expect(persisted.refreshToken).toBe('refresh-token-1');
      expect(persisted.email).toBe('reader@example.com');

      const statusRes = await app.inject({ method: 'GET', url: '/api/gdrive/status' });
      expect(statusRes.json()).toMatchObject({
        configured: true,
        connected: true,
        email: 'reader@example.com',
      });

      // Advance clock past expiry to trigger automatic token refresh on next Drive call
      now += 3600 * 1000 + 5000;
      const foldersRes = await app.inject({ method: 'GET', url: '/api/gdrive/folders' });
      expect(foldersRes.statusCode).toBe(200);
      expect(calls.some((c) => c === 'POST https://oauth2.googleapis.com/token')).toBe(true);

      // Disconnect removes stored credentials
      const disconnectRes = await app.inject({ method: 'POST', url: '/api/gdrive/disconnect' });
      expect(disconnectRes.statusCode).toBe(200);
      expect(existsSync(credentialsPath)).toBe(false);

      const afterDisconnect = await app.inject({ method: 'GET', url: '/api/gdrive/status' });
      expect(afterDisconnect.json()).toMatchObject({
        configured: true,
        connected: false,
      });
    } finally {
      await app.close();
    }
  });
});

function writeConnectedCredentials(credentialsPath: string, folder?: { id: string; name: string }) {
  writeFileSync(
    credentialsPath,
    JSON.stringify({
      accessToken: 'valid-access-token',
      refreshToken: 'valid-refresh-token',
      expiresAt: Date.now() + 3600 * 1000,
      email: 'reader@example.com',
      ...(folder ? { folder } : {}),
    }),
  );
}

describe('Google Drive folders (#17), backups (#18), and direct restore (#19)', () => {
  it('lists folders by parent, creates a folder, and persists the selected folder across restart', async () => {
    const dir = makeTempDir('bb-gdrive-folders-');
    const credentialsPath = path.join(dir, 'gdrive-credentials.json');
    writeConnectedCredentials(credentialsPath);

    const seenUrls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      seenUrls.push(`${init?.method ?? 'GET'} ${url}`);

      if (url.startsWith('https://www.googleapis.com/drive/v3/files') && (init?.method ?? 'GET') === 'GET') {
        const parsed = new URL(url);
        const q = parsed.searchParams.get('q') ?? '';
        if (q.includes("'parent-1' in parents")) {
          return new Response(
            JSON.stringify({ files: [{ id: 'sub-1', name: 'Bookshelf Backups', parents: ['parent-1'] }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({ files: [{ id: 'parent-1', name: 'Backups', parents: ['root'] }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.startsWith('https://www.googleapis.com/drive/v3/files') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body.mimeType).toBe('application/vnd.google-apps.folder');
        return new Response(
          JSON.stringify({ id: 'created-1', name: body.name, parents: body.parents }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('unexpected', { status: 500 });
    };

    const gdriveOpts = {
      config: { clientId: 'cid', clientSecret: 'csecret' },
      credentialsPath,
      fetchImpl,
    };

    const app1 = buildApp({ databasePath: path.join(dir, 'live.sqlite'), googleDrive: gdriveOpts });
    try {
      const rootFolders = await app1.inject({ method: 'GET', url: '/api/gdrive/folders' });
      expect(rootFolders.statusCode).toBe(200);
      expect(rootFolders.json().folders).toEqual([
        { id: 'parent-1', name: 'Backups', parents: ['root'] },
      ]);

      const subFolders = await app1.inject({
        method: 'GET',
        url: '/api/gdrive/folders?parentId=parent-1',
      });
      expect(subFolders.statusCode).toBe(200);
      expect(subFolders.json().folders).toEqual([
        { id: 'sub-1', name: 'Bookshelf Backups', parents: ['parent-1'] },
      ]);

      const createRes = await app1.inject({
        method: 'POST',
        url: '/api/gdrive/folders',
        payload: { name: 'New Backup Folder', parentId: 'parent-1' },
      });
      expect(createRes.statusCode).toBe(201);
      expect(createRes.json()).toEqual({
        id: 'created-1',
        name: 'New Backup Folder',
        parents: ['parent-1'],
      });

      const selectRes = await app1.inject({
        method: 'PUT',
        url: '/api/gdrive/folder',
        payload: { id: 'created-1', name: 'New Backup Folder' },
      });
      expect(selectRes.statusCode).toBe(200);
      expect(selectRes.json().folder).toEqual({ id: 'created-1', name: 'New Backup Folder' });
    } finally {
      await app1.close();
    }

    // Restart server and confirm selected folder persisted
    const app2 = buildApp({ databasePath: path.join(dir, 'live.sqlite'), googleDrive: gdriveOpts });
    try {
      const status = await app2.inject({ method: 'GET', url: '/api/gdrive/status' });
      expect(status.json().folder).toEqual({ id: 'created-1', name: 'New Backup Folder' });
    } finally {
      await app2.close();
    }
  });

  it('uploads, lists, and deletes Drive Backups and returns error when no folder is selected', async () => {
    const dir = makeTempDir('bb-gdrive-crud-');
    const credentialsPath = path.join(dir, 'gdrive-credentials.json');
    writeConnectedCredentials(credentialsPath);

    const filesStore: Array<{ id: string; name: string; modifiedTime: string; size: number }> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files') && method === 'POST') {
        const body = init?.body as Buffer;
        const text = body.toString('utf8');
        const nameMatch = text.match(/"name":"([^"]+)"/);
        const file = {
          id: 'drive-file-1',
          name: nameMatch?.[1] ?? 'unknown.sqlite',
          modifiedTime: '2026-12-23T22:00:00.000Z',
          size: body.byteLength,
        };
        filesStore.push(file);
        return new Response(JSON.stringify(file), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.startsWith('https://www.googleapis.com/drive/v3/files') && method === 'GET') {
        return new Response(
          JSON.stringify({
            files: [...filesStore, { id: 'ignored', name: 'notes.txt', modifiedTime: '', size: 10 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.startsWith('https://www.googleapis.com/drive/v3/files/drive-file-1') && method === 'DELETE') {
        filesStore.length = 0;
        return new Response(null, { status: 204 });
      }

      return new Response('unexpected', { status: 500 });
    };

    const app = buildApp({
      databasePath: path.join(dir, 'live.sqlite'),
      googleDrive: {
        config: { clientId: 'cid', clientSecret: 'csecret' },
        credentialsPath,
        fetchImpl,
      },
    });

    try {
      // No folder selected yet
      const noFolderRes = await app.inject({ method: 'POST', url: '/api/gdrive/backups' });
      expect(noFolderRes.statusCode).toBe(400);
      expect(noFolderRes.json().error).toMatch(/folder/i);

      // Select folder
      await app.inject({
        method: 'PUT',
        url: '/api/gdrive/folder',
        payload: { id: 'folder-1', name: 'BB Backups' },
      });

      // Upload snapshot
      const uploadRes = await app.inject({ method: 'POST', url: '/api/gdrive/backups' });
      expect(uploadRes.statusCode).toBe(201);
      const uploaded = uploadRes.json() as { id: string; name: string; size: number };
      expect(uploaded.id).toBe('drive-file-1');
      expect(uploaded.name).toMatch(/^bookshelf-beaver-backup-\d{4}-\d{2}-\d{2}-\d{6}\.sqlite$/);
      expect(uploaded.size).toBeGreaterThan(0);

      // List backups filters to .sqlite files
      const listRes = await app.inject({ method: 'GET', url: '/api/gdrive/backups' });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().backups).toHaveLength(1);
      expect(listRes.json().backups[0].id).toBe('drive-file-1');

      // Delete backup
      const delRes = await app.inject({
        method: 'DELETE',
        url: '/api/gdrive/backups/drive-file-1',
      });
      expect(delRes.statusCode).toBe(204);

      const listAfter = await app.inject({ method: 'GET', url: '/api/gdrive/backups' });
      expect(listAfter.json().backups).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('inspects and restores directly from a Google Drive Backup, rejects invalid files, and saves Safety Snapshot', async () => {
    const dir = makeTempDir('bb-gdrive-restore-');
    const credentialsPath = path.join(dir, 'gdrive-credentials.json');
    writeConnectedCredentials(credentialsPath, { id: 'folder-1', name: 'BB Backups' });

    // Create a valid backup buffer to serve from Drive
    const srcRepo = createDatabase(path.join(dir, 'source.sqlite'));
    const restoredTitle: Title = {
      ...structuredClone(SEED_TITLES[0]),
      id: 'title-from-drive',
      title: 'Drive Restored Film',
    };
    const restoredList: List = { id: 'list-drive', name: 'Drive List', color: '#6b9be8' };
    srcRepo.replaceTitles([restoredTitle]);
    srcRepo.replaceLists([restoredList]);
    srcRepo.replaceShelves(['Cloud Shelf']);
    const validBuffer = srcRepo.exportSnapshotBuffer();
    srcRepo.close();

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/files/bad-file?alt=media')) {
        return new Response(Buffer.from('not a sqlite db'), { status: 200 });
      }
      if (url.includes('/files/good-file?alt=media')) {
        return new Response(new Uint8Array(validBuffer), {
          status: 200,
          headers: { 'Content-Type': 'application/x-sqlite3' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const dbPath = path.join(dir, 'live.sqlite');
    const app = buildApp({
      databasePath: dbPath,
      googleDrive: {
        config: { clientId: 'cid', clientSecret: 'csecret' },
        credentialsPath,
        fetchImpl,
      },
    });

    try {
      // Invalid Drive file is rejected and leaves live DB untouched
      const badInspect = await app.inject({
        method: 'POST',
        url: '/api/gdrive/backups/bad-file/inspect',
      });
      expect(badInspect.statusCode).toBe(400);
      expect(badInspect.json().error).toMatch(/sqlite/i);

      const badRestore = await app.inject({
        method: 'POST',
        url: '/api/gdrive/backups/bad-file/restore',
      });
      expect(badRestore.statusCode).toBe(400);
      const liveAfterBad = (await app.inject({ method: 'GET', url: '/api/collection' })).json();
      expect(liveAfterBad.titles).toEqual(SEED_TITLES);

      // Valid Drive file preview
      const inspectRes = await app.inject({
        method: 'POST',
        url: '/api/gdrive/backups/good-file/inspect',
      });
      expect(inspectRes.statusCode).toBe(200);
      expect(inspectRes.json().counts).toEqual({
        titles: 1,
        holdings: restoredTitle.holdings.length,
        lists: 1,
        shelves: 1,
      });

      // Restore from Drive creates Safety Snapshot and replaces live collection
      const restoreRes = await app.inject({
        method: 'POST',
        url: '/api/gdrive/backups/good-file/restore',
      });
      expect(restoreRes.statusCode).toBe(200);
      const restored = restoreRes.json() as {
        collection: { titles: Title[]; lists: List[]; shelves: string[] };
        safetySnapshot: string | null;
      };
      expect(restored.collection.titles).toEqual([restoredTitle]);
      expect(restored.collection.lists).toEqual([restoredList]);
      expect(restored.collection.shelves).toEqual(['Cloud Shelf']);
      expect(restored.safetySnapshot).toMatch(/^pre-restore-\d{4}-\d{2}-\d{2}-\d{6}\.sqlite$/);
      expect(existsSync(path.join(dir, restored.safetySnapshot!))).toBe(true);
    } finally {
      await app.close();
    }
  });
});
