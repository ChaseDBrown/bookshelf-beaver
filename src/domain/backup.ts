import type { List, Title } from './types';

export const BACKUP_FORMAT = 'bookshelf-beaver-backup' as const;
export const BACKUP_VERSION = 1 as const;
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

export interface BackupCollection {
  titles: Title[];
  lists: List[];
  shelves: string[];
}

export interface BackupDocument {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  collection: BackupCollection;
}

export interface SafetySnapshotSummary {
  id: string;
  createdAt: string;
  counts: BackupCounts;
  sizeBytes: number;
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
  createdAt?: string;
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
