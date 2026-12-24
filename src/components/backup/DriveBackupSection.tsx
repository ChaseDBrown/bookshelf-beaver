import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Cloud,
  Folder,
  FolderPlus,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BackupService,
  isDriveAuthExpiredError,
  type BackupPreview,
  type DriveBackupFile,
  type DriveFolder,
  type GoogleDriveStatus,
} from '../../services/BackupService';
import { formatBytes, formatTimestamp } from './format';

interface Props {
  restoring: boolean;
  error: string | null;
  onError: (message: string | null) => void;
  onClearErrors: () => void;
  onStageRestore: (backup: DriveBackupFile, preview: BackupPreview) => void;
  onNotify: (message: string) => void;
}

export function DriveBackupSection({
  restoring,
  error,
  onError,
  onClearErrors,
  onStageRestore,
  onNotify,
}: Props) {
  const [driveStatus, setDriveStatus] = useState<GoogleDriveStatus | null>(null);
  const [driveLoading, setDriveLoading] = useState(true);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [showFolderBrowser, setShowFolderBrowser] = useState(false);
  const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const currentFolder = folderStack[folderStack.length - 1];

  const handleDriveError = useCallback(
    (err: unknown, fallback: string) => {
      if (isDriveAuthExpiredError(err)) {
        setDriveStatus((prev) => (prev ? { ...prev, connected: false, authExpired: true } : prev));
        setDriveBackups([]);
        setShowFolderBrowser(false);
      }
      onError(err instanceof Error ? err.message : fallback);
    },
    [onError],
  );

  const loadDriveBackups = useCallback(async () => {
    setLoadingBackups(true);
    try {
      const list = await BackupService.listDriveBackups();
      setDriveBackups(list);
    } catch (err) {
      handleDriveError(err, 'Failed to list Google Drive Backups.');
    } finally {
      setLoadingBackups(false);
    }
  }, [handleDriveError]);

  const refreshDriveStatus = useCallback(async () => {
    setDriveLoading(true);
    onError(null);
    try {
      const status = await BackupService.getDriveStatus();
      setDriveStatus(status);
      if (status.connected && status.folder) {
        await loadDriveBackups();
      } else {
        setDriveBackups([]);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to check Google Drive status.');
    } finally {
      setDriveLoading(false);
    }
  }, [loadDriveBackups, onError]);

  useEffect(() => {
    void refreshDriveStatus();
  }, [refreshDriveStatus]);

  const loadFolders = useCallback(
    async (parentId: string) => {
      setLoadingFolders(true);
      onError(null);
      try {
        const items = await BackupService.listDriveFolders(parentId);
        setFolders(items);
      } catch (err) {
        handleDriveError(err, 'Failed to load folders.');
      } finally {
        setLoadingFolders(false);
      }
    },
    [handleDriveError, onError],
  );

  const handleOpenFolderBrowser = () => {
    setShowFolderBrowser(true);
    setFolderStack([{ id: 'root', name: 'My Drive' }]);
    void loadFolders('root');
  };

  const handleEnterFolder = (folder: DriveFolder) => {
    setFolderStack((prev) => [...prev, { id: folder.id, name: folder.name }]);
    void loadFolders(folder.id);
  };

  const handleGoBackFolder = () => {
    if (folderStack.length <= 1) return;
    const nextStack = folderStack.slice(0, -1);
    setFolderStack(nextStack);
    void loadFolders(nextStack[nextStack.length - 1].id);
  };

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setDriveBusy(true);
    onError(null);
    try {
      const created = await BackupService.createDriveFolder(trimmed, currentFolder.id);
      setNewFolderName('');
      setFolders((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      onNotify(`Created folder "${created.name}"`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create folder.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSelectFolder = async (folder: { id: string; name: string }) => {
    setDriveBusy(true);
    onError(null);
    try {
      const status = await BackupService.selectDriveFolder(folder);
      setDriveStatus(status);
      setShowFolderBrowser(false);
      await loadDriveBackups();
      onNotify(`Selected Backup folder "${folder.name}"`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to select folder.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleInspectDriveBackup = async (backup: DriveBackupFile) => {
    onClearErrors();
    setDriveBusy(true);
    try {
      const preview = await BackupService.inspectDriveBackup(backup.id);
      onStageRestore(backup, preview);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to validate Google Drive Backup.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleConnectDrive = async () => {
    setDriveBusy(true);
    onError(null);
    try {
      const status = await BackupService.connectDrive();
      setDriveStatus(status);
      if (status.folder) {
        await loadDriveBackups();
      }
      onNotify('Connected to Google Drive');
    } catch (err) {
      handleDriveError(err, 'Failed to connect Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = async () => {
    setDriveBusy(true);
    onError(null);
    try {
      const status = await BackupService.disconnectDrive();
      setDriveStatus(status);
      setDriveBackups([]);
      setShowFolderBrowser(false);
      onNotify('Disconnected Google Drive');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to disconnect Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleUploadDriveBackup = async () => {
    setDriveBusy(true);
    onError(null);
    try {
      const uploaded = await BackupService.uploadDriveBackup();
      setDriveBackups((prev) => [uploaded, ...prev]);
      onNotify(`Uploaded Backup "${uploaded.name}" to Google Drive`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to upload Backup to Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDeleteDriveBackup = async (backup: DriveBackupFile) => {
    setDriveBusy(true);
    onError(null);
    try {
      await BackupService.deleteDriveBackup(backup.id);
      setDriveBackups((prev) => prev.filter((b) => b.id !== backup.id));
      setConfirmDeleteId(null);
      onNotify(`Deleted Drive Backup "${backup.name}"`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete Drive Backup.');
    } finally {
      setDriveBusy(false);
    }
  };

  return (
    <section className="detail-card" style={{ padding: 14, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <Cloud size={16} />
          <span>Google Drive</span>
        </div>
        {driveStatus?.connected && (
          <button className="btn btn-sm" onClick={handleDisconnectDrive} disabled={driveBusy}>
            Disconnect
          </button>
        )}
      </div>

      {driveLoading ? (
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Checking Google Drive…</div>
      ) : !driveStatus?.configured ? (
        <div style={{ fontSize: 13, color: 'var(--text-muted)', display: 'grid', gap: 6 }}>
          <p style={{ margin: 0 }}>
            Google Drive Backup is not configured. Set the build-time public Client ID env var or
            add an override in Settings (uses client-side OAuth with the <code>drive.file</code>{' '}
            scope):
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <code>VITE_GOOGLE_CLIENT_ID</code>
          </div>
          <p style={{ margin: 0, fontSize: 12 }}>
            Local Backup &amp; Restore works without any Google configuration.
          </p>
        </div>
      ) : !driveStatus.connected ? (
        <div style={{ display: 'grid', gap: 10 }}>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
            {driveStatus.authExpired
              ? 'Your Google Drive session expired. Reconnect to continue accessing your Backup folder.'
              : 'Connect your Google Drive account to save and restore Backups in an app-managed folder (drive.file scope).'}
          </p>
          <div>
            <button
              className="btn btn-primary btn-sm"
              onClick={handleConnectDrive}
              disabled={driveBusy}
            >
              <Cloud size={14} />
              {driveStatus.authExpired ? 'Reconnect Google Drive' : 'Connect Google Drive'}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Connected as <strong>{driveStatus.email ?? 'Google account'}</strong>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              fontSize: 13,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Folder size={15} />
              <span>
                {driveStatus.folder ? driveStatus.folder.name : 'No Backup folder selected'}
              </span>
            </div>
            <button className="btn btn-sm" onClick={handleOpenFolderBrowser}>
              Choose Folder
            </button>
          </div>

          {showFolderBrowser && (
            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: 10,
                display: 'grid',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                  <button
                    className="btn btn-sm"
                    disabled={folderStack.length <= 1}
                    onClick={handleGoBackFolder}
                    aria-label="Go back"
                  >
                    <ArrowLeft size={13} />
                  </button>
                  <strong>{currentFolder.name}</strong>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={driveBusy}
                    onClick={() => void handleSelectFolder(currentFolder)}
                  >
                    Select This Folder
                  </button>
                  <button className="btn btn-sm" onClick={() => setShowFolderBrowser(false)}>
                    Close
                  </button>
                </div>
              </div>

              <div style={{ maxHeight: 160, overflowY: 'auto', display: 'grid', gap: 4 }}>
                {loadingFolders ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Loading folders…</div>
                ) : folders.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    No subfolders here.
                  </div>
                ) : (
                  folders.map((folder) => (
                    <div
                      key={folder.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '4px 6px',
                        borderRadius: 6,
                        fontSize: 13,
                      }}
                    >
                      <button
                        className="btn btn-sm"
                        style={{ border: 'none', background: 'transparent', padding: '2px 4px' }}
                        onClick={() => handleEnterFolder(folder)}
                      >
                        <Folder size={14} />
                        {folder.name}
                      </button>
                      <button className="btn btn-sm" onClick={() => void handleSelectFolder(folder)}>
                        Select
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  style={{ padding: '5px 8px', fontSize: 12.5 }}
                  placeholder="New folder name…"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleCreateFolder()}
                />
                <button
                  className="btn btn-sm"
                  disabled={driveBusy || !newFolderName.trim()}
                  onClick={() => void handleCreateFolder()}
                >
                  <FolderPlus size={14} />
                  Create Folder
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              className="btn btn-primary btn-sm"
              disabled={driveBusy || !driveStatus.folder}
              onClick={() => void handleUploadDriveBackup()}
            >
              {driveBusy ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              Back Up to Google Drive
            </button>
            {driveStatus.folder && (
              <button
                className="btn btn-sm"
                disabled={loadingBackups}
                onClick={() => void loadDriveBackups()}
              >
                Refresh List
              </button>
            )}
          </div>
          {!driveStatus.folder && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Choose a Google Drive folder above before creating or listing Backups.
            </div>
          )}

          {driveStatus.folder && (
            <div style={{ display: 'grid', gap: 6 }}>
              {loadingBackups ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Loading Drive Backups…
                </div>
              ) : driveBackups.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  No .json Backups saved in this folder yet.
                </div>
              ) : (
                driveBackups.map((backup) => (
                  <div
                    key={backup.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, wordBreak: 'break-all' }}>{backup.name}</div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        {formatTimestamp(backup.modifiedTime)} · {formatBytes(backup.size)}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <button
                        className="btn btn-sm"
                        disabled={driveBusy || restoring}
                        onClick={() => void handleInspectDriveBackup(backup)}
                      >
                        <RotateCcw size={13} />
                        Restore
                      </button>
                      {confirmDeleteId === backup.id ? (
                        <>
                          <button
                            className="btn btn-sm"
                            style={{ color: 'var(--danger)' }}
                            disabled={driveBusy}
                            onClick={() => void handleDeleteDriveBackup(backup)}
                          >
                            Confirm
                          </button>
                          <button className="btn btn-sm" onClick={() => setConfirmDeleteId(null)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          className="icon-btn"
                          aria-label={`Delete ${backup.name}`}
                          disabled={driveBusy}
                          onClick={() => setConfirmDeleteId(backup.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <div style={{ color: 'var(--danger)', fontSize: 12.5 }} role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
