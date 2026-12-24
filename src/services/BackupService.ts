import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  MAX_BACKUP_BYTES,
  type BackupCounts,
  type BackupDocument,
  type BackupPreview,
  type DriveBackupFile,
  type DriveFolder,
  type GoogleDriveStatus,
  type SafetySnapshotSummary,
} from '../domain/backup';
import { CollectionService, type CollectionState } from './CollectionService';
import { SAFETY_SNAPSHOTS_STORE, reqToPromise, txComplete, withDb } from './idb';

export type {
  BackupCounts,
  BackupDocument,
  BackupPreview,
  DriveBackupFile,
  DriveFolder,
  GoogleDriveStatus,
  SafetySnapshotSummary,
};

export interface RestoreResult {
  collection: CollectionState;
  counts: BackupCounts;
  safetySnapshot: string | null;
}

interface SafetySnapshotRecord {
  id: 'latest';
  createdAt: string;
  backup: BackupDocument;
  sizeBytes: number;
}

const LATEST_SNAPSHOT_ID = 'latest' as const;
const SQLITE_MAGIC = 'SQLite format 3\0';

function countCollection(collection: CollectionState): BackupCounts {
  return {
    titles: collection.titles.length,
    holdings: collection.titles.reduce((sum, t) => sum + (Array.isArray(t.holdings) ? t.holdings.length : 0), 0),
    lists: collection.lists.length,
    shelves: collection.shelves.length,
  };
}

function buildBackupDocument(collection: CollectionState, createdAt = new Date().toISOString()): BackupDocument {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt,
    collection: {
      titles: collection.titles,
      lists: collection.lists,
      shelves: collection.shelves,
    },
  };
}

function timestampSlug(iso: string): string {
  return iso.replace(/[:.]/g, '-').replace('T', '_').replace(/Z$/, '');
}

function isLegacySqliteFile(file: File, bytes: Uint8Array): boolean {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.sqlite') || lower.endsWith('.sqlite3') || lower.endsWith('.db')) {
    return true;
  }
  if (bytes.byteLength >= SQLITE_MAGIC.length) {
    const header = new TextDecoder().decode(bytes.subarray(0, SQLITE_MAGIC.length));
    if (header === SQLITE_MAGIC) return true;
  }
  return false;
}

function parseAndValidateBackup(raw: string, sizeBytes: number): { document: BackupDocument; preview: BackupPreview } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file must contain a JSON object.');
  }

  const doc = parsed as Partial<BackupDocument>;
  if (doc.format !== BACKUP_FORMAT) {
    throw new Error(`Unsupported backup format. Expected "${BACKUP_FORMAT}".`);
  }

  if (doc.version !== BACKUP_VERSION) {
    throw new Error(
      `Unsupported backup version "${String(doc.version)}". Expected version ${BACKUP_VERSION}.`,
    );
  }

  const collection = doc.collection;
  if (!collection || typeof collection !== 'object') {
    throw new Error('Backup file is missing a valid "collection" object.');
  }

  if (
    !Array.isArray(collection.titles) ||
    !Array.isArray(collection.lists) ||
    !Array.isArray(collection.shelves)
  ) {
    throw new Error('Backup "collection" must include titles, lists, and shelves arrays.');
  }

  const normalized: BackupDocument = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: typeof doc.createdAt === 'string' && doc.createdAt ? doc.createdAt : new Date().toISOString(),
    collection: {
      titles: collection.titles,
      lists: collection.lists,
      shelves: collection.shelves,
    },
  };

  return {
    document: normalized,
    preview: {
      counts: countCollection(normalized.collection),
      sizeBytes,
      createdAt: normalized.createdAt,
    },
  };
}

async function readAndValidateBackupFile(file: File): Promise<{ document: BackupDocument; preview: BackupPreview }> {
  if (file.size > MAX_BACKUP_BYTES) {
    throw new Error('Backup file exceeds the 50 MB size limit.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (isLegacySqliteFile(file, bytes)) {
    throw new Error(
      'Legacy SQLite (.sqlite/.db) Backups are no longer supported. Please use a versioned JSON Backup file.',
    );
  }

  const text = new TextDecoder().decode(bytes);
  return parseAndValidateBackup(text, buffer.byteLength);
}

async function saveLatestSafetySnapshot(collection: CollectionState): Promise<string> {
  const createdAt = new Date().toISOString();
  const backup = buildBackupDocument(collection, createdAt);
  const serialized = JSON.stringify(backup, null, 2);
  const sizeBytes = new TextEncoder().encode(serialized).byteLength;

  const record: SafetySnapshotRecord = {
    id: LATEST_SNAPSHOT_ID,
    createdAt,
    backup,
    sizeBytes,
  };

  await withDb(async (db) => {
    const tx = db.transaction([SAFETY_SNAPSHOTS_STORE], 'readwrite');
    const done = txComplete(tx);
    const store = tx.objectStore(SAFETY_SNAPSHOTS_STORE);
    store.clear();
    store.put(record);
    await done;
  });

  return `safety-snapshot-${timestampSlug(createdAt)}.json`;
}

async function readLatestSafetySnapshotRecord(): Promise<SafetySnapshotRecord | null> {
  return withDb(async (db) => {
    const tx = db.transaction([SAFETY_SNAPSHOTS_STORE], 'readonly');
    const done = txComplete(tx);
    const record = await reqToPromise<SafetySnapshotRecord | undefined>(
      tx.objectStore(SAFETY_SNAPSHOTS_STORE).get(LATEST_SNAPSHOT_ID),
    );
    await done;
    return record ?? null;
  });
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
    const collection = await CollectionService.loadAll();
    const doc = buildBackupDocument(collection);
    const json = JSON.stringify(doc, null, 2);
    const filename = `bookshelf-beaver-backup-${timestampSlug(doc.createdAt)}.json`;
    return {
      blob: new Blob([json], { type: 'application/json' }),
      filename,
    };
  },

  async inspectLocalBackup(file: File): Promise<BackupPreview> {
    const { preview } = await readAndValidateBackupFile(file);
    return preview;
  },

  async restoreLocalBackup(file: File): Promise<RestoreResult> {
    const { document, preview } = await readAndValidateBackupFile(file);
    const current = await CollectionService.loadAll();
    const safetySnapshot = await saveLatestSafetySnapshot(current);
    const collection = await CollectionService.replaceCollection(document.collection);
    return {
      collection,
      counts: preview.counts,
      safetySnapshot,
    };
  },

  async getLatestSafetySnapshot(): Promise<SafetySnapshotSummary | null> {
    const record = await readLatestSafetySnapshotRecord();
    if (!record) return null;
    return {
      id: record.id,
      createdAt: record.createdAt,
      counts: countCollection(record.backup.collection),
      sizeBytes: record.sizeBytes,
    };
  },

  async downloadSafetySnapshot(): Promise<{ blob: Blob; filename: string }> {
    const record = await readLatestSafetySnapshotRecord();
    if (!record) {
      throw new Error('No Safety Snapshot is available yet.');
    }
    const json = JSON.stringify(record.backup, null, 2);
    return {
      blob: new Blob([json], { type: 'application/json' }),
      filename: `bookshelf-beaver-safety-snapshot-${timestampSlug(record.createdAt)}.json`,
    };
  },

  async restoreSafetySnapshot(): Promise<RestoreResult> {
    const record = await readLatestSafetySnapshotRecord();
    if (!record) {
      throw new Error('No Safety Snapshot is available to restore.');
    }
    const collection = await CollectionService.replaceCollection(record.backup.collection);
    return {
      collection,
      counts: countCollection(collection),
      safetySnapshot: null,
    };
  },

  // --- Google Drive endpoints (migrated to client-side OAuth in #28) ---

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
