import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DriveAuthExpiredError,
  GOOGLE_DRIVE_FOLDER_KEY,
  GoogleDriveService,
} from './GoogleDriveService';
import { SettingsService } from './SettingsService';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('GoogleDriveService (client-side GIS + Drive REST v3)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    GoogleDriveService.setTokenForTest(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    GoogleDriveService.setTokenForTest(null);
  });

  it('prefers Settings Client ID override over build-time VITE_GOOGLE_CLIENT_ID', () => {
    expect(GoogleDriveService.getStatus(undefined).configured).toBe(false);
    expect(GoogleDriveService.getClientId('build-client-id')).toBe('build-client-id');
    expect(GoogleDriveService.getStatus('build-client-id').configured).toBe(true);

    SettingsService.saveSettings({ tmdbApiKey: '', googleClientId: 'override-client-id' });
    expect(GoogleDriveService.getClientId('build-client-id')).toBe('override-client-id');
  });

  it('lists and creates folders via Drive REST v3 with Bearer token', async () => {
    GoogleDriveService.setTokenForTest({
      accessToken: 'tok-123',
      expiresAt: Date.now() + 60_000,
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ files: [{ id: 'f1', name: 'Backups' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'f2', name: 'Beaver Backups' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const folders = await GoogleDriveService.listFolders('root');
    expect(folders).toEqual([{ id: 'f1', name: 'Backups' }]);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('https://www.googleapis.com/drive/v3/files?'),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok-123' }),
      }),
    );

    const created = await GoogleDriveService.createFolder('Beaver Backups', 'root');
    expect(created).toEqual({ id: 'f2', name: 'Beaver Backups' });
  });

  it('uploads, lists, downloads, and deletes JSON backups in the selected folder', async () => {
    GoogleDriveService.setTokenForTest({
      accessToken: 'tok-abc',
      expiresAt: Date.now() + 60_000,
    });
    GoogleDriveService.selectFolder({ id: 'folder-1', name: 'My Backups' });
    expect(JSON.parse(globalThis.localStorage.getItem(GOOGLE_DRIVE_FOLDER_KEY)!)).toEqual({
      id: 'folder-1',
      name: 'My Backups',
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'file-1',
            name: 'backup.json',
            modifiedTime: '2026-12-24T00:00:00Z',
            size: '42',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            files: [
              { id: 'file-1', name: 'backup.json', modifiedTime: '2026-12-24T00:00:00Z', size: '42' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response('{"hello":"world"}', { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const uploaded = await GoogleDriveService.uploadBackup(
      new Blob(['{"hello":"world"}'], { type: 'application/json' }),
      'backup.json',
    );
    expect(uploaded).toMatchObject({ id: 'file-1', name: 'backup.json', size: 42 });

    const backups = await GoogleDriveService.listBackups();
    expect(backups).toHaveLength(1);

    const content = await GoogleDriveService.downloadBackupText('file-1');
    expect(content).toBe('{"hello":"world"}');

    await GoogleDriveService.deleteBackup('file-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://www.googleapis.com/drive/v3/files/file-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('throws DriveAuthExpiredError and marks authExpired when token expires or Drive returns 401', async () => {
    GoogleDriveService.setTokenForTest({
      accessToken: 'expired-tok',
      expiresAt: Date.now() - 1000,
    });

    await expect(GoogleDriveService.listFolders('root')).rejects.toThrow(DriveAuthExpiredError);
    expect(GoogleDriveService.getStatus('client-id').authExpired).toBe(true);

    GoogleDriveService.setTokenForTest({
      accessToken: 'revoked-tok',
      expiresAt: Date.now() + 60_000,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response('Unauthorized', { status: 401 })),
    );

    await expect(GoogleDriveService.listFolders('root')).rejects.toThrow(DriveAuthExpiredError);
    expect(GoogleDriveService.getStatus('client-id').connected).toBe(false);
    expect(GoogleDriveService.getStatus('client-id').authExpired).toBe(true);
  });
});
