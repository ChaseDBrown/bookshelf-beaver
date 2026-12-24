import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MAX_BACKUP_SIZE_BYTES } from './backup';

const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const GOOGLE_DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_LEEWAY_MS = 60 * 1000;

export class GoogleDriveError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = 'GoogleDriveError';
    this.statusCode = statusCode;
  }
}

export interface GoogleDriveConfig {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
}

export interface GoogleDriveServiceOptions {
  config?: GoogleDriveConfig;
  credentialsPath?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface DriveFolder {
  id: string;
  name: string;
  parents?: string[];
}

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size: number;
}

interface StoredGoogleDriveState {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  email?: string;
  folder?: { id: string; name: string };
}

export interface GoogleDriveStatus {
  configured: boolean;
  connected: boolean;
  email?: string;
  folder?: { id: string; name: string };
  missingEnv?: string[];
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function createGoogleDriveService(
  databasePath: string,
  options: GoogleDriveServiceOptions = {},
) {
  const fetchFn = options.fetchImpl ?? fetch;
  const nowFn = options.now ?? (() => Date.now());

  const clientId = options.config
    ? options.config.clientId?.trim() || undefined
    : process.env.GOOGLE_CLIENT_ID?.trim() || undefined;
  const clientSecret = options.config
    ? options.config.clientSecret?.trim() || undefined
    : process.env.GOOGLE_CLIENT_SECRET?.trim() || undefined;
  const redirectUri = options.config
    ? options.config.redirectUri?.trim() || 'http://127.0.0.1:3001/api/gdrive/callback'
    : process.env.GOOGLE_REDIRECT_URI?.trim() || 'http://127.0.0.1:3001/api/gdrive/callback';

  const credentialsPath =
    options.credentialsPath ??
    (databasePath !== ':memory:'
      ? path.join(path.dirname(databasePath), 'gdrive-credentials.json')
      : null);

  const missingEnv: string[] = [];
  if (!clientId) missingEnv.push('GOOGLE_CLIENT_ID');
  if (!clientSecret) missingEnv.push('GOOGLE_CLIENT_SECRET');
  const configured = missingEnv.length === 0;

  let state: StoredGoogleDriveState | null = null;
  const pendingStates = new Map<string, number>();

  const loadPersistedState = () => {
    if (!credentialsPath || !existsSync(credentialsPath)) return;
    try {
      const parsed = JSON.parse(readFileSync(credentialsPath, 'utf8')) as StoredGoogleDriveState;
      if (parsed && typeof parsed.accessToken === 'string') {
        state = parsed;
      }
    } catch {
      state = null;
    }
  };

  loadPersistedState();

  const savePersistedState = (next: StoredGoogleDriveState | null) => {
    state = next;
    if (!credentialsPath) return;
    if (!next) {
      if (existsSync(credentialsPath)) {
        rmSync(credentialsPath, { force: true });
      }
      return;
    }
    mkdirSync(path.dirname(credentialsPath), { recursive: true });
    writeFileSync(credentialsPath, JSON.stringify(next, null, 2), { mode: 0o600 });
  };

  const ensureConfigured = () => {
    if (!configured) {
      throw new GoogleDriveError(
        `Google Drive is not configured. Set ${missingEnv.join(', ')} (and optionally GOOGLE_REDIRECT_URI) in your environment.`,
        503,
      );
    }
  };

  const ensureConnected = (): StoredGoogleDriveState => {
    ensureConfigured();
    if (!state) {
      throw new GoogleDriveError('Google Drive is not connected. Please connect your account first.', 401);
    }
    return state;
  };

  const pruneExpiredStates = () => {
    const now = nowFn();
    for (const [token, expiresAt] of pendingStates.entries()) {
      if (expiresAt <= now) pendingStates.delete(token);
    }
  };

  const refreshAccessToken = async (): Promise<string> => {
    const current = ensureConnected();
    if (!current.refreshToken) {
      throw new GoogleDriveError('Google Drive session expired. Please reconnect your account.', 401);
    }

    const params = new URLSearchParams({
      client_id: clientId!,
      client_secret: clientSecret!,
      refresh_token: current.refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });

    if (!res.ok) {
      throw new GoogleDriveError('Failed to refresh Google Drive access token. Please reconnect.', 401);
    }

    const payload = (await res.json()) as {
      access_token: string;
      expires_in?: number;
      refresh_token?: string;
    };

    const next: StoredGoogleDriveState = {
      ...current,
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token ?? current.refreshToken,
      expiresAt: nowFn() + (payload.expires_in ?? 3600) * 1000,
    };
    savePersistedState(next);
    return next.accessToken;
  };

  const getValidAccessToken = async (): Promise<string> => {
    const current = ensureConnected();
    if (current.expiresAt <= nowFn() + REFRESH_LEEWAY_MS) {
      return refreshAccessToken();
    }
    return current.accessToken;
  };

  const driveFetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const token = await getValidAccessToken();
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetchFn(url, { ...init, headers });
  };

  const getStatus = (): GoogleDriveStatus => {
    if (!configured) {
      return {
        configured: false,
        connected: false,
        missingEnv,
      };
    }
    return {
      configured: true,
      connected: state !== null,
      ...(state?.email ? { email: state.email } : {}),
      ...(state?.folder ? { folder: state.folder } : {}),
    };
  };

  const createAuthUrl = (): string => {
    ensureConfigured();
    pruneExpiredStates();
    const oauthState = randomBytes(16).toString('hex');
    pendingStates.set(oauthState, nowFn() + STATE_TTL_MS);

    const url = new URL(GOOGLE_AUTH_ENDPOINT);
    url.searchParams.set('client_id', clientId!);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', GOOGLE_DRIVE_SCOPE);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('state', oauthState);
    return url.toString();
  };

  const handleCallback = async (code: string, oauthState: string): Promise<GoogleDriveStatus> => {
    ensureConfigured();
    pruneExpiredStates();

    if (!code || !oauthState) {
      throw new GoogleDriveError('Missing authorization code or state parameter.', 400);
    }

    const expectedExpiry = pendingStates.get(oauthState);
    if (!expectedExpiry || expectedExpiry <= nowFn()) {
      throw new GoogleDriveError('Invalid or expired OAuth state parameter.', 400);
    }
    pendingStates.delete(oauthState);

    const params = new URLSearchParams({
      code,
      client_id: clientId!,
      client_secret: clientSecret!,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    const tokenRes = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });

    if (!tokenRes.ok) {
      throw new GoogleDriveError('Failed to exchange Google OAuth authorization code.', 400);
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    let email: string | undefined;
    try {
      const aboutRes = await fetchFn(`${GOOGLE_DRIVE_API_BASE}/about?fields=user(emailAddress)`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (aboutRes.ok) {
        const about = (await aboutRes.json()) as { user?: { emailAddress?: string } };
        email = about.user?.emailAddress;
      }
    } catch {
      // Email lookup is best-effort
    }

    const next: StoredGoogleDriveState = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? state?.refreshToken,
      expiresAt: nowFn() + (tokenData.expires_in ?? 3600) * 1000,
      ...(email ? { email } : {}),
      ...(state?.folder ? { folder: state.folder } : {}),
    };
    savePersistedState(next);
    return getStatus();
  };

  const disconnect = (): GoogleDriveStatus => {
    ensureConfigured();
    savePersistedState(null);
    return getStatus();
  };

  const listFolders = async (parentId: string = 'root'): Promise<DriveFolder[]> => {
    const safeParent = escapeDriveQueryValue(parentId || 'root');
    const q = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and '${safeParent}' in parents`;
    const url = new URL(`${GOOGLE_DRIVE_API_BASE}/files`);
    url.searchParams.set('q', q);
    url.searchParams.set('fields', 'files(id,name,parents)');
    url.searchParams.set('orderBy', 'name');
    url.searchParams.set('pageSize', '100');

    const res = await driveFetch(url.toString());
    if (!res.ok) {
      throw new GoogleDriveError('Failed to list Google Drive folders.', 502);
    }
    const payload = (await res.json()) as { files?: DriveFolder[] };
    return payload.files ?? [];
  };

  const createFolder = async (name: string, parentId: string = 'root'): Promise<DriveFolder> => {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new GoogleDriveError('Folder name is required.', 400);
    }

    const res = await driveFetch(`${GOOGLE_DRIVE_API_BASE}/files?fields=id,name,parents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: trimmed,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId || 'root'],
      }),
    });
    if (!res.ok) {
      throw new GoogleDriveError('Failed to create Google Drive folder.', 502);
    }
    return (await res.json()) as DriveFolder;
  };

  const selectFolder = (folder: { id: string; name: string }): GoogleDriveStatus => {
    const current = ensureConnected();
    const id = folder.id?.trim();
    const name = folder.name?.trim();
    if (!id || !name) {
      throw new GoogleDriveError('Folder id and name are required.', 400);
    }
    savePersistedState({ ...current, folder: { id, name } });
    return getStatus();
  };

  const ensureFolderSelected = (): { id: string; name: string } => {
    const current = ensureConnected();
    if (!current.folder) {
      throw new GoogleDriveError('No Google Drive Backup folder selected. Choose a folder first.', 400);
    }
    return current.folder;
  };

  const uploadBackup = async (buffer: Buffer, filename: string): Promise<DriveBackupFile> => {
    const folder = ensureFolderSelected();
    const boundary = `bb-boundary-${randomBytes(8).toString('hex')}`;
    const metadata = JSON.stringify({
      name: filename,
      parents: [folder.id],
    });

    const preamble = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
        `--${boundary}\r\nContent-Type: application/x-sqlite3\r\n\r\n`,
      'utf8',
    );
    const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const multipartBody = Buffer.concat([preamble, buffer, epilogue]);

    const res = await driveFetch(
      `${GOOGLE_DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,modifiedTime,size`,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
          'Content-Length': String(multipartBody.byteLength),
        },
        body: multipartBody,
      },
    );

    if (!res.ok) {
      throw new GoogleDriveError('Failed to upload Backup to Google Drive.', 502);
    }

    const created = (await res.json()) as {
      id: string;
      name: string;
      modifiedTime?: string;
      size?: string | number;
    };
    return {
      id: created.id,
      name: created.name,
      modifiedTime: created.modifiedTime ?? new Date(nowFn()).toISOString(),
      size: Number(created.size ?? buffer.byteLength),
    };
  };

  const listBackups = async (): Promise<DriveBackupFile[]> => {
    const folder = ensureFolderSelected();
    const safeFolder = escapeDriveQueryValue(folder.id);
    const q = `'${safeFolder}' in parents and trashed = false and name contains '.sqlite'`;
    const url = new URL(`${GOOGLE_DRIVE_API_BASE}/files`);
    url.searchParams.set('q', q);
    url.searchParams.set('fields', 'files(id,name,modifiedTime,size)');
    url.searchParams.set('orderBy', 'modifiedTime desc');
    url.searchParams.set('pageSize', '100');

    const res = await driveFetch(url.toString());
    if (!res.ok) {
      throw new GoogleDriveError('Failed to list Google Drive Backups.', 502);
    }

    const payload = (await res.json()) as {
      files?: Array<{ id: string; name: string; modifiedTime?: string; size?: string | number }>;
    };
    return (payload.files ?? [])
      .filter((f) => f.name.toLowerCase().endsWith('.sqlite'))
      .map((f) => ({
        id: f.id,
        name: f.name,
        modifiedTime: f.modifiedTime ?? '',
        size: Number(f.size ?? 0),
      }));
  };

  const deleteBackup = async (fileId: string): Promise<void> => {
    ensureConnected();
    if (!fileId?.trim()) {
      throw new GoogleDriveError('Backup file ID is required.', 400);
    }
    const res = await driveFetch(`${GOOGLE_DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new GoogleDriveError('Failed to delete Google Drive Backup.', 502);
    }
  };

  const downloadBackup = async (fileId: string): Promise<Buffer> => {
    ensureConnected();
    if (!fileId?.trim()) {
      throw new GoogleDriveError('Backup file ID is required.', 400);
    }
    const res = await driveFetch(
      `${GOOGLE_DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    );
    if (!res.ok) {
      throw new GoogleDriveError('Failed to download Backup from Google Drive.', 502);
    }
    const contentLength = Number(res.headers.get('content-length') ?? 0);
    if (contentLength > MAX_BACKUP_SIZE_BYTES) {
      throw new GoogleDriveError('Backup file exceeds the 50 MB maximum size limit.', 413);
    }
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.byteLength > MAX_BACKUP_SIZE_BYTES) {
      throw new GoogleDriveError('Backup file exceeds the 50 MB maximum size limit.', 413);
    }
    return buffer;
  };

  return {
    getStatus,
    createAuthUrl,
    handleCallback,
    disconnect,
    listFolders,
    createFolder,
    selectFolder,
    uploadBackup,
    listBackups,
    deleteBackup,
    downloadBackup,
  };
}
