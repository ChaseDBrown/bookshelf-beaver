import type { DriveBackupFile, DriveFolder, GoogleDriveStatus } from '../domain/backup';
import { SettingsService } from './SettingsService';

export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_DRIVE_FOLDER_KEY = 'bookshelf-beaver:gdrive-folder';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Your Google Drive session expired. Please reconnect to continue.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

interface TokenState {
  accessToken: string;
  expiresAt: number;
  email?: string;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient(config: {
          client_id: string;
          scope: string;
          callback: (resp: GisTokenResponse) => void;
          error_callback?: (err: { type?: string; message?: string }) => void;
        }): {
          requestAccessToken(options?: { prompt?: string }): void;
        };
        revoke?: (token: string, done?: () => void) => void;
      };
    };
  };
}

let tokenState: TokenState | null = null;
let authExpiredFlag = false;
let gisLoadPromise: Promise<void> | null = null;

function getStorage(): Storage | undefined {
  return typeof globalThis.localStorage === 'undefined' ? undefined : globalThis.localStorage;
}

function readSelectedFolder(): { id: string; name: string } | undefined {
  const raw = getStorage()?.getItem(GOOGLE_DRIVE_FOLDER_KEY);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as { id?: string; name?: string };
    if (typeof parsed.id === 'string' && typeof parsed.name === 'string') {
      return { id: parsed.id, name: parsed.name };
    }
  } catch {
    // ignore malformed storage
  }
  return undefined;
}

function writeSelectedFolder(folder: { id: string; name: string } | undefined): void {
  const storage = getStorage();
  if (!storage) return;
  if (!folder) storage.removeItem(GOOGLE_DRIVE_FOLDER_KEY);
  else storage.setItem(GOOGLE_DRIVE_FOLDER_KEY, JSON.stringify(folder));
}

function loadGisScript(): Promise<void> {
  const g = (globalThis as unknown as GisWindow).google;
  if (g?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  if (typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity Services is unavailable in this environment.'));
  }

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services script.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function getValidToken(): string {
  if (!tokenState) {
    authExpiredFlag = true;
    throw new DriveAuthExpiredError('Please connect your Google Drive account first.');
  }
  if (Date.now() >= tokenState.expiresAt) {
    tokenState = null;
    authExpiredFlag = true;
    throw new DriveAuthExpiredError();
  }
  return tokenState.accessToken;
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getValidToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });

  if (res.status === 401) {
    tokenState = null;
    authExpiredFlag = true;
    throw new DriveAuthExpiredError();
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      if (data.error?.message) detail = data.error.message;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(`Google Drive request failed (${detail}).`);
  }

  return res;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Client-side Google Drive REST v3 adapter using Google Identity Services (GIS)
 * with the least-privilege `drive.file` scope and no client secret.
 */
export const GoogleDriveService = {
  getClientId(buildTimeClientId?: string): string | undefined {
    return SettingsService.getGoogleClientId(buildTimeClientId);
  },

  getStatus(buildTimeClientId?: string): GoogleDriveStatus {
    const clientId = this.getClientId(buildTimeClientId);
    if (!clientId) {
      return { configured: false, connected: false };
    }
    if (tokenState && Date.now() >= tokenState.expiresAt) {
      tokenState = null;
      authExpiredFlag = true;
    }
    const connected = Boolean(tokenState);
    return {
      configured: true,
      connected,
      authExpired: !connected && authExpiredFlag ? true : undefined,
      email: tokenState?.email,
      folder: readSelectedFolder(),
    };
  },

  /** Exposed for unit tests to inject or expire an in-memory access token. */
  setTokenForTest(token: TokenState | null): void {
    tokenState = token;
    authExpiredFlag = false;
  },

  async connect(buildTimeClientId?: string): Promise<GoogleDriveStatus> {
    const clientId = this.getClientId(buildTimeClientId);
    if (!clientId) {
      throw new Error(
        'No Google OAuth Client ID is configured. Set VITE_GOOGLE_CLIENT_ID or add an override in Settings.',
      );
    }

    await loadGisScript();
    const oauth2 = (globalThis as unknown as GisWindow).google?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error('Google Identity Services OAuth client failed to initialize.');
    }

    const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_DRIVE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(new Error(resp.error_description ?? resp.error ?? 'Google sign-in was cancelled.'));
            return;
          }
          resolve(resp);
        },
        error_callback: (err) => {
          reject(new Error(err.message ?? err.type ?? 'Google sign-in popup failed.'));
        },
      });
      client.requestAccessToken({ prompt: '' });
    });

    const expiresInMs = Math.max(60, (tokenResp.expires_in ?? 3600) - 60) * 1000;
    tokenState = {
      accessToken: tokenResp.access_token!,
      expiresAt: Date.now() + expiresInMs,
    };
    authExpiredFlag = false;

    try {
      const aboutRes = await driveFetch(`${DRIVE_API_BASE}/about?fields=user(emailAddress)`);
      const about = (await aboutRes.json()) as { user?: { emailAddress?: string } };
      if (tokenState && about.user?.emailAddress) {
        tokenState.email = about.user.emailAddress;
      }
    } catch {
      // Email lookup is optional; ignore failures if token is otherwise valid.
    }

    return this.getStatus(buildTimeClientId);
  },

  disconnect(buildTimeClientId?: string): GoogleDriveStatus {
    const current = tokenState;
    tokenState = null;
    authExpiredFlag = false;
    if (current) {
      const oauth2 = (globalThis as unknown as GisWindow).google?.accounts?.oauth2;
      oauth2?.revoke?.(current.accessToken);
    }
    return this.getStatus(buildTimeClientId);
  },

  async listFolders(parentId = 'root'): Promise<DriveFolder[]> {
    const q = `mimeType = 'application/vnd.google-apps.folder' and '${escapeDriveQueryValue(parentId)}' in parents and trashed = false`;
    const params = new URLSearchParams({
      q,
      fields: 'files(id,name,parents)',
      orderBy: 'name',
      pageSize: '100',
    });
    const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`);
    const data = (await res.json()) as { files?: DriveFolder[] };
    return data.files ?? [];
  },

  async createFolder(name: string, parentId = 'root'): Promise<DriveFolder> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Folder name is required.');
    }
    const res = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name,parents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: trimmed,
        mimeType: 'application/vnd.google-apps.folder',
        parents: parentId && parentId !== 'root' ? [parentId] : undefined,
      }),
    });
    return (await res.json()) as DriveFolder;
  },

  selectFolder(folder: { id: string; name: string }): GoogleDriveStatus {
    writeSelectedFolder(folder);
    return this.getStatus();
  },

  async listBackups(folderId?: string): Promise<DriveBackupFile[]> {
    const targetFolderId = folderId ?? readSelectedFolder()?.id;
    if (!targetFolderId) {
      return [];
    }
    const q = `'${escapeDriveQueryValue(targetFolderId)}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`;
    const params = new URLSearchParams({
      q,
      fields: 'files(id,name,modifiedTime,size)',
      orderBy: 'modifiedTime desc',
      pageSize: '50',
    });
    const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`);
    const data = (await res.json()) as {
      files?: Array<{ id: string; name: string; modifiedTime?: string; size?: string | number }>;
    };
    return (data.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      modifiedTime: f.modifiedTime ?? '',
      size: Number(f.size ?? 0),
    }));
  },

  async uploadBackup(blob: Blob, filename: string, folderId?: string): Promise<DriveBackupFile> {
    const targetFolderId = folderId ?? readSelectedFolder()?.id;
    if (!targetFolderId) {
      throw new Error('Please select a Google Drive folder before uploading a Backup.');
    }

    const boundary = `bookshelf-beaver-${Date.now().toString(36)}`;
    const metadata = JSON.stringify({
      name: filename,
      parents: [targetFolderId],
      mimeType: 'application/json',
    });
    const content = await blob.text();
    const body = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      metadata,
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      content,
      `--${boundary}--`,
    ].join('\r\n');

    const res = await driveFetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,modifiedTime,size`,
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      },
    );
    const created = (await res.json()) as {
      id: string;
      name: string;
      modifiedTime?: string;
      size?: string | number;
    };
    return {
      id: created.id,
      name: created.name,
      modifiedTime: created.modifiedTime ?? new Date().toISOString(),
      size: Number(created.size ?? blob.size),
    };
  },

  async downloadBackupText(fileId: string): Promise<string> {
    const res = await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`);
    return res.text();
  },

  async deleteBackup(fileId: string): Promise<void> {
    await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
  },
};
