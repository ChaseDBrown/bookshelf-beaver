import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, HardDrive, Loader2, RotateCcw, Upload } from 'lucide-react';
import {
  BackupService,
  type BackupPreview,
  type RestoreResult,
  type SafetySnapshotSummary,
} from '../../services/BackupService';
import { formatBytes, formatTimestamp } from './format';

interface Props {
  restoring: boolean;
  error: string | null;
  onError: (message: string | null) => void;
  onClearErrors: () => void;
  onStageRestore: (file: File, preview: BackupPreview) => void;
  onRestored: (result: RestoreResult) => void;
  onClose: () => void;
  onNotify: (message: string) => void;
}

export function LocalBackupSection({
  restoring,
  error,
  onError,
  onClearErrors,
  onStageRestore,
  onRestored,
  onClose,
  onNotify,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [inspectingLocal, setInspectingLocal] = useState(false);
  const [safetySnapshot, setSafetySnapshot] = useState<SafetySnapshotSummary | null>(null);
  const [safetyBusy, setSafetyBusy] = useState(false);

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

  const handleDownloadLocal = async () => {
    setDownloading(true);
    onError(null);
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
      onError(err instanceof Error ? err.message : 'Failed to download Backup.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadSafetySnapshot = async () => {
    setSafetyBusy(true);
    onError(null);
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
      onError(err instanceof Error ? err.message : 'Failed to download Safety Snapshot.');
    } finally {
      setSafetyBusy(false);
    }
  };

  const handleRestoreSafetySnapshot = async () => {
    setSafetyBusy(true);
    onError(null);
    try {
      const result = await BackupService.restoreSafetySnapshot();
      onRestored(result);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to restore Safety Snapshot.');
    } finally {
      setSafetyBusy(false);
    }
  };

  const handleLocalFileChosen = async (file: File | null) => {
    if (!file) return;
    onClearErrors();
    setInspectingLocal(true);
    try {
      const preview = await BackupService.inspectLocalBackup(file);
      onStageRestore(file, preview);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Invalid Backup file.');
    } finally {
      setInspectingLocal(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <section className="detail-card" style={{ padding: 14, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
        <HardDrive size={16} />
        <span>Local Backup</span>
      </div>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
        Download a versioned <code>.json</code> Backup (excluding browser Settings and API keys) or
        restore from a local Backup file (up to 50 MB).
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
          accept=".json,application/json"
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
            Captured {formatTimestamp(safetySnapshot.createdAt)} · {safetySnapshot.counts.titles}{' '}
            Titles, {safetySnapshot.counts.holdings} Holdings, {safetySnapshot.counts.lists} Lists,{' '}
            {safetySnapshot.counts.shelves} Shelves ({formatBytes(safetySnapshot.sizeBytes)})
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
      {error && (
        <div style={{ color: '#c44536', fontSize: 12.5 }} role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
