import type { CollectionState } from './CollectionService';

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

export interface RestoreResult {
  collection: CollectionState;
  counts: BackupCounts;
  safetySnapshot: string | null;
}

export interface GoogleDriveStatus {
  configured: boolean;
  connected: boolean;
  email?: string;
  folder?: { id: string; name: string };
  missingEnv?: string[];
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

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data && typeof data.error === 'string' && data.error.trim()) {
      return data.error;
    }
  } catch {
    // ignore non-JSON body
  }
  return fallback;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof ArrayBuffer) && !ArrayBuffer.isView(init.body)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const msg = await parseErrorMessage(res, `Request failed (${res.status})`);
    throw new Error(msg);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const BackupService = {
  async downloadLocalBackup(): Promise<{ blob: Blob; filename: string }> {
    const res = await fetch('/api/backup/export');
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res, 'Failed to download backup.'));
    }
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] ?? 'bookshelf-beaver-backup.sqlite';
    const blob = await res.blob();
    return { blob, filename };
  },

  async inspectLocalBackup(file: File): Promise<BackupPreview> {
    const data = await file.arrayBuffer();
    return requestJson<BackupPreview>('/api/backup/restore/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: data,
    });
  },

  async restoreLocalBackup(file: File): Promise<RestoreResult> {
    const data = await file.arrayBuffer();
    return requestJson<RestoreResult>('/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: data,
    });
  },

  async getDriveStatus(): Promise<GoogleDriveStatus> {
    return requestJson<GoogleDriveStatus>('/api/gdrive/status');
  },

  async getDriveAuthUrl(): Promise<string> {
    const data = await requestJson<{ url: string }>('/api/gdrive/auth-url');
    return data.url;
  },

  async disconnectDrive(): Promise<GoogleDriveStatus> {
    return requestJson<GoogleDriveStatus>('/api/gdrive/disconnect', { method: 'POST' });
  },

  async listDriveFolders(parentId: string = 'root'): Promise<DriveFolder[]> {
    const data = await requestJson<{ folders: DriveFolder[] }>(
      `/api/gdrive/folders?parentId=${encodeURIComponent(parentId)}`,
    );
    return data.folders;
  },

  async createDriveFolder(name: string, parentId: string = 'root'): Promise<DriveFolder> {
    return requestJson<DriveFolder>('/api/gdrive/folders', {
      method: 'POST',
      body: JSON.stringify({ name, parentId }),
    });
  },

  async selectDriveFolder(folder: { id: string; name: string }): Promise<GoogleDriveStatus> {
    return requestJson<GoogleDriveStatus>('/api/gdrive/folder', {
      method: 'PUT',
      body: JSON.stringify(folder),
    });
  },

  async uploadDriveBackup(): Promise<DriveBackupFile> {
    return requestJson<DriveBackupFile>('/api/gdrive/backups', { method: 'POST' });
  },

  async listDriveBackups(): Promise<DriveBackupFile[]> {
    const data = await requestJson<{ backups: DriveBackupFile[] }>('/api/gdrive/backups');
    return data.backups;
  },

  async deleteDriveBackup(fileId: string): Promise<void> {
    await requestJson<void>(`/api/gdrive/backups/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
  },

  async inspectDriveBackup(fileId: string): Promise<BackupPreview> {
    return requestJson<BackupPreview>(
      `/api/gdrive/backups/${encodeURIComponent(fileId)}/inspect`,
      { method: 'POST' },
    );
  },

  async restoreDriveBackup(fileId: string): Promise<RestoreResult> {
    return requestJson<RestoreResult>(
      `/api/gdrive/backups/${encodeURIComponent(fileId)}/restore`,
      { method: 'POST' },
    );
  },
};
