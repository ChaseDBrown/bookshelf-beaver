import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Cloud,
  Download,
  Folder,
  FolderPlus,
  HardDrive,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useModalDialog } from '../hooks/useModalDialog';
import {
  BackupService,
  type BackupPreview,
  type DriveBackupFile,
  type DriveFolder,
  type GoogleDriveStatus,
  type RestoreResult,
  type SafetySnapshotSummary,
} from '../services/BackupService';

interface Props {
  onClose: () => void;
  onRestored: (result: RestoreResult) => void;
  onNotify: (message: string) => void;
}

type PendingRestore =
  | { source: 'local'; file: File; label: string; preview: BackupPreview }
  | { source: 'drive'; fileId: string; label: string; preview: BackupPreview };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string): string {
  if (!iso) return 'Unknown date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function BackupRestoreModal({ onClose, onRestored, onNotify }: Props) {
  const { titleId, dialogRef } = useModalDialog(onClose);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [downloading, setDownloading] = useState(false);
  const [inspectingLocal, setInspectingLocal] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  const [safetySnapshot, setSafetySnapshot] = useState<SafetySnapshotSummary | null>(null);
  const [safetyBusy, setSafetyBusy] = useState(false);

  // Google Drive state
  const [driveStatus, setDriveStatus] = useState<GoogleDriveStatus | null>(null);
  const [driveLoading, setDriveLoading] = useState(true);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Folder browser state
  const [showFolderBrowser, setShowFolderBrowser] = useState(false);
  const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const currentFolder = folderStack[folderStack.length - 1];

  const loadDriveBackups = useCallback(async () => {
    setLoadingBackups(true);
    try {
      const list = await BackupService.listDriveBackups();
      setDriveBackups(list);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to list Google Drive Backups.');
    } finally {
      setLoadingBackups(false);
    }
  }, []);

  const refreshDriveStatus = useCallback(async () => {
    setDriveLoading(true);
    setDriveError(null);
    try {
      const status = await BackupService.getDriveStatus();
      setDriveStatus(status);
      if (status.connected && status.folder) {
        await loadDriveBackups();
      } else {
        setDriveBackups([]);
      }
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to check Google Drive status.');
    } finally {
      setDriveLoading(false);
    }
  }, [loadDriveBackups]);

  const refreshSafetySnapshot = useCallback(async () => {
    try {
      const snap = await BackupService.getLatestSafetySnapshot();
      setSafetySnapshot(snap);
    } catch {
      setSafetySnapshot(null);
    }
  }, []);

  useEffect(() => {
    void refreshSafetySnapshot();
  }, [refreshSafetySnapshot]);

  useEffect(() => {
    void refreshDriveStatus();
  }, [refreshDriveStatus]);

  useEffect(() => {
    const allowedOrigins = new Set([window.location.origin, 'http://127.0.0.1:3001', 'http://localhost:3001']);
    const handleMessage = (event: MessageEvent) => {
      if (!allowedOrigins.has(event.origin)) return;
      if (event.data && typeof event.data === 'object' && event.data.type === 'gdrive-connected') {
        void refreshDriveStatus();
        onNotify('Connected to Google Drive');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [refreshDriveStatus, onNotify]);

  const loadFolders = useCallback(async (parentId: string) => {
    setLoadingFolders(true);
    setDriveError(null);
    try {
      const items = await BackupService.listDriveFolders(parentId);
      setFolders(items);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to load folders.');
    } finally {
      setLoadingFolders(false);
    }
  }, []);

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
    setDriveError(null);
    try {
      const created = await BackupService.createDriveFolder(trimmed, currentFolder.id);
      setNewFolderName('');
      setFolders((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      onNotify(`Created folder "${created.name}"`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to create folder.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSelectFolder = async (folder: { id: string; name: string }) => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      const status = await BackupService.selectDriveFolder(folder);
      setDriveStatus(status);
      setShowFolderBrowser(false);
      await loadDriveBackups();
      onNotify(`Selected Backup folder "${folder.name}"`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to select folder.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDownloadLocal = async () => {
    setDownloading(true);
    setLocalError(null);
    try {
      const { blob, filename } = await BackupService.downloadLocalBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`Downloaded Backup "${filename}"`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to download Backup.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadSafetySnapshot = async () => {
    setSafetyBusy(true);
    setLocalError(null);
    try {
      const { blob, filename } = await BackupService.downloadSafetySnapshot();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`Downloaded Safety Snapshot "${filename}"`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to download Safety Snapshot.');
    } finally {
      setSafetyBusy(false);
    }
  };

  const handleRestoreSafetySnapshot = async () => {
    setSafetyBusy(true);
    setLocalError(null);
    try {
      const result = await BackupService.restoreSafetySnapshot();
      onRestored(result);
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to restore Safety Snapshot.');
    } finally {
      setSafetyBusy(false);
    }
  };

  const handleLocalFileChosen = async (file: File | null) => {
    if (!file) return;
    setLocalError(null);
    setDriveError(null);
    setPendingRestore(null);
    setInspectingLocal(true);
    try {
      const preview = await BackupService.inspectLocalBackup(file);
      setPendingRestore({ source: 'local', file, label: file.name, preview });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Invalid Backup file.');
    } finally {
      setInspectingLocal(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleInspectDriveBackup = async (backup: DriveBackupFile) => {
    setLocalError(null);
    setDriveError(null);
    setPendingRestore(null);
    setDriveBusy(true);
    try {
      const preview = await BackupService.inspectDriveBackup(backup.id);
      setPendingRestore({ source: 'drive', fileId: backup.id, label: backup.name, preview });
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to validate Google Drive Backup.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setRestoring(true);
    setLocalError(null);
    setDriveError(null);
    try {
      const result =
        pendingRestore.source === 'local'
          ? await BackupService.restoreLocalBackup(pendingRestore.file)
          : await BackupService.restoreDriveBackup(pendingRestore.fileId);
      setPendingRestore(null);
      onRestored(result);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Restore failed.';
      if (pendingRestore.source === 'local') setLocalError(msg);
      else setDriveError(msg);
    } finally {
      setRestoring(false);
    }
  };

  const handleConnectDrive = async () => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      const url = await BackupService.getDriveAuthUrl();
      const popup = window.open(url, 'bookshelf-beaver-gdrive-oauth', 'width=540,height=680');
      if (!popup) {
        setDriveError('Popup was blocked by the browser. Allow popups to connect Google Drive.');
      }
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to start Google Drive connection.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = async () => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      const status = await BackupService.disconnectDrive();
      setDriveStatus(status);
      setDriveBackups([]);
      setShowFolderBrowser(false);
      onNotify('Disconnected Google Drive');
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to disconnect Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleUploadDriveBackup = async () => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      const uploaded = await BackupService.uploadDriveBackup();
      setDriveBackups((prev) => [uploaded, ...prev]);
      onNotify(`Uploaded Backup "${uploaded.name}" to Google Drive`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to upload Backup to Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDeleteDriveBackup = async (backup: DriveBackupFile) => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      await BackupService.deleteDriveBackup(backup.id);
      setDriveBackups((prev) => prev.filter((b) => b.id !== backup.id));
      setConfirmDeleteId(null);
      onNotify(`Deleted Drive Backup "${backup.name}"`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Failed to delete Drive Backup.');
    } finally {
      setDriveBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-panel"
        style={{ maxWidth: 680 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 id={titleId} style={{ fontSize: 18, fontWeight: 650 }}>
              Backup &amp; Restore
            </h2>
            <p className="detail-subtitle" style={{ marginTop: 2 }}>
              Save or restore a lossless SQLite snapshot of your Titles, Holdings, Lists, and Shelves.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 18 }}>
          {/* Pending Restore Confirmation Preview */}
          {pendingRestore && (
            <div
              style={{
                border: '1px solid var(--accent)',
                background: 'var(--bg-elevated)',
                borderRadius: 10,
                padding: 14,
                display: 'grid',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <AlertTriangle size={16} style={{ color: 'var(--accent)' }} />
                <span>Confirm Restore from {pendingRestore.label}</span>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                This will replace your entire active collection with the contents of this Backup (no
                merge). An automatic local Safety Snapshot will be saved before replacing live data.
              </p>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 8,
                  fontSize: 12.5,
                }}
              >
                <div className="detail-card" style={{ padding: 8, textAlign: 'center' }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>
                    {pendingRestore.preview.counts.titles}
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>Titles</div>
                </div>
                <div className="detail-card" style={{ padding: 8, textAlign: 'center' }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>
                    {pendingRestore.preview.counts.holdings}
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>Holdings</div>
                </div>
                <div className="detail-card" style={{ padding: 8, textAlign: 'center' }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>
                    {pendingRestore.preview.counts.lists}
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>Lists</div>
                </div>
                <div className="detail-card" style={{ padding: 8, textAlign: 'center' }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>
                    {pendingRestore.preview.counts.shelves}
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>Shelves</div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  className="btn btn-sm"
                  disabled={restoring}
                  onClick={() => setPendingRestore(null)}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={restoring}
                  onClick={handleConfirmRestore}
                >
                  {restoring ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
                  Confirm Restore
                </button>
              </div>
            </div>
          )}

          {/* Local Backup & Restore Section */}
          <section className="detail-card" style={{ padding: 14, display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <HardDrive size={16} />
              <span>Local Backup</span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
              Download a versioned <code>.json</code> Backup (excluding browser Settings and API
              keys) or restore from a local Backup file (up to 50 MB).
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={handleDownloadLocal}
                disabled={downloading || restoring || safetyBusy}
              >
                {downloading ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                Download Backup (.json)
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json,.sqlite,.db"
                style={{ display: 'none' }}
                onChange={(e) => void handleLocalFileChosen(e.target.files?.[0] ?? null)}
              />
              <button
                className="btn btn-sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={inspectingLocal || restoring || safetyBusy}
              >
                {inspectingLocal ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                Restore from Local File
              </button>
            </div>
            {safetySnapshot && (
              <div
                style={{
                  borderTop: '1px solid var(--border)',
                  paddingTop: 10,
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>Latest Safety Snapshot</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Captured {formatTimestamp(safetySnapshot.createdAt)} ·{' '}
                  {safetySnapshot.counts.titles} Titles, {safetySnapshot.counts.holdings} Holdings,{' '}
                  {safetySnapshot.counts.lists} Lists, {safetySnapshot.counts.shelves} Shelves (
                  {formatBytes(safetySnapshot.sizeBytes)})
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    className="btn btn-sm"
                    onClick={handleDownloadSafetySnapshot}
                    disabled={safetyBusy || restoring}
                  >
                    <Download size={14} />
                    Download Safety Snapshot
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={handleRestoreSafetySnapshot}
                    disabled={safetyBusy || restoring}
                  >
                    {safetyBusy ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
                    Restore Safety Snapshot
                  </button>
                </div>
              </div>
            )}
            {localError && (
              <div style={{ color: '#c44536', fontSize: 12.5 }} role="alert">
                {localError}
              </div>
            )}
          </section>

          {/* Google Drive Section */}
          <section className="detail-card" style={{ padding: 14, display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <Cloud size={16} />
                <span>Google Drive</span>
              </div>
              {driveStatus?.connected && (
                <button
                  className="btn btn-sm"
                  onClick={handleDisconnectDrive}
                  disabled={driveBusy}
                >
                  Disconnect
                </button>
              )}
            </div>

            {driveLoading ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Checking Google Drive…</div>
            ) : !driveStatus?.configured ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', display: 'grid', gap: 6 }}>
                <p style={{ margin: 0 }}>
                  Google Drive Backup is not configured on this server. To enable it, set these
                  environment variables and restart:
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <code>GOOGLE_CLIENT_ID</code>
                  <code>GOOGLE_CLIENT_SECRET</code>
                  <code>GOOGLE_REDIRECT_URI</code>
                </div>
                <p style={{ margin: 0, fontSize: 12 }}>
                  Local Backup &amp; Restore works without any Google configuration.
                </p>
              </div>
            ) : !driveStatus.connected ? (
              <div style={{ display: 'grid', gap: 10 }}>
                <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                  Connect your Google Drive account to save and restore Backups directly from a folder
                  of your choice.
                </p>
                <div>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={handleConnectDrive}
                    disabled={driveBusy}
                  >
                    <Cloud size={14} />
                    Connect Google Drive
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Connected as <strong>{driveStatus.email ?? 'Google account'}</strong>
                </div>

                {/* Selected Folder Row */}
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

                {/* In-app Folder Browser */}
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
                        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                          Loading folders…
                        </div>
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
                            <button
                              className="btn btn-sm"
                              onClick={() => void handleSelectFolder(folder)}
                            >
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

                {/* Drive Actions */}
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

                {/* Drive Backup List */}
                {driveStatus.folder && (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {loadingBackups ? (
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                        Loading Drive Backups…
                      </div>
                    ) : driveBackups.length === 0 ? (
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                        No .sqlite Backups saved in this folder yet.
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
                            <div style={{ fontWeight: 600, wordBreak: 'break-all' }}>
                              {backup.name}
                            </div>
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
                                  style={{ color: '#c44536' }}
                                  disabled={driveBusy}
                                  onClick={() => void handleDeleteDriveBackup(backup)}
                                >
                                  Confirm
                                </button>
                                <button
                                  className="btn btn-sm"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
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

            {driveError && (
              <div style={{ color: '#c44536', fontSize: 12.5 }} role="alert">
                {driveError}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
