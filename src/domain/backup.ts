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
