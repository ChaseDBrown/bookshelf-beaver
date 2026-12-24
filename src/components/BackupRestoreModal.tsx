import { useCallback, useState } from 'react';
import { X } from 'lucide-react';
import { useModalDialog } from '../hooks/useModalDialog';
import {
  BackupService,
  type BackupPreview,
  type DriveBackupFile,
  type RestoreResult,
} from '../services/BackupService';
import { DriveBackupSection } from './backup/DriveBackupSection';
import { LocalBackupSection } from './backup/LocalBackupSection';
import { RestorePreviewPanel } from './backup/RestorePreviewPanel';

interface Props {
  onClose: () => void;
  onRestored: (result: RestoreResult) => void;
  onNotify: (message: string) => void;
}

type PendingRestore =
  | { source: 'local'; file: File; label: string; preview: BackupPreview }
  | { source: 'drive'; fileId: string; label: string; preview: BackupPreview };

export function BackupRestoreModal({ onClose, onRestored, onNotify }: Props) {
  const { titleId, dialogRef } = useModalDialog(onClose);

  const [restoring, setRestoring] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);

  const clearErrors = useCallback(() => {
    setLocalError(null);
    setDriveError(null);
    setPendingRestore(null);
  }, []);

  const handleStageLocalRestore = useCallback((file: File, preview: BackupPreview) => {
    setPendingRestore({ source: 'local', file, label: file.name, preview });
  }, []);

  const handleStageDriveRestore = useCallback((backup: DriveBackupFile, preview: BackupPreview) => {
    setPendingRestore({ source: 'drive', fileId: backup.id, label: backup.name, preview });
  }, []);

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
              Save or restore a versioned JSON Backup of your Titles, Holdings, Lists, and Shelves.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 18 }}>
          {pendingRestore && (
            <RestorePreviewPanel
              label={pendingRestore.label}
              preview={pendingRestore.preview}
              restoring={restoring}
              onCancel={() => setPendingRestore(null)}
              onConfirm={handleConfirmRestore}
            />
          )}

          <LocalBackupSection
            restoring={restoring}
            error={localError}
            onError={setLocalError}
            onClearErrors={clearErrors}
            onStageRestore={handleStageLocalRestore}
            onRestored={onRestored}
            onClose={onClose}
            onNotify={onNotify}
          />

          <DriveBackupSection
            restoring={restoring}
            error={driveError}
            onError={setDriveError}
            onClearErrors={clearErrors}
            onStageRestore={handleStageDriveRestore}
            onNotify={onNotify}
          />
        </div>
      </div>
    </div>
  );
}
