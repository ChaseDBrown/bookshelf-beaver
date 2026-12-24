import { useState } from 'react';
import { AlertTriangle, Download, Loader2, Trash2, X } from 'lucide-react';
import { useModalDialog } from '../hooks/useModalDialog';
import { BackupService } from '../services/BackupService';
import { triggerBlobDownload } from './backup/format';

interface Props {
  onClose: () => void;
  onConfirm: () => Promise<void>;
  onNotify: (message: string) => void;
}

export function StartFreshModal({ onClose, onConfirm, onNotify }: Props) {
  const { titleId, dialogRef } = useModalDialog(onClose);
  const [downloading, setDownloading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDownloadBackup = async () => {
    setDownloading(true);
    setError(null);
    try {
      const { blob, filename } = await BackupService.downloadLocalBackup();
      triggerBlobDownload(blob, filename);
      onNotify(`Downloaded Backup "${filename}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download Backup.');
    } finally {
      setDownloading(false);
    }
  };

  const handleConfirm = async () => {
    setClearing(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear collection.');
      setClearing(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        className="modal-card narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <AlertTriangle size={18} className="danger-text" />
            <h2 id={titleId} className="modal-title">
              Start Fresh?
            </h2>
          </div>
          <button
            className="icon-btn"
            onClick={onClose}
            aria-label="Close Start Fresh dialog"
            disabled={clearing}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body modal-body-stack">
          <p className="modal-copy">
            This will leave demo mode, clear all <strong>Titles</strong>, <strong>Lists</strong>,
            and <strong>Shelves</strong> from this browser, and turn off simulated/fallback{' '}
            <strong>Metadata Source</strong> matches.
          </p>
          <p className="field-hint">
            Your collection will stay empty when you reload the page (sample data will not be
            re-added automatically). You can restore sample data later from the sidebar footer or
            turn simulated matches back on in Settings.
          </p>

          <div className="panel info-banner backup-prompt-panel">
            <Download size={16} className="info-banner-icon" />
            <div className="backup-prompt-body">
              <p>Want to save a Backup of your current collection first?</p>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handleDownloadBackup()}
                disabled={downloading || clearing}
              >
                {downloading ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                Download Backup (.json)
              </button>
            </div>
          </div>

          {error && (
            <div className="danger-text field-hint" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose} disabled={clearing}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void handleConfirm()}
            disabled={clearing || downloading}
          >
            {clearing ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
            Start Fresh
          </button>
        </div>
      </div>
    </div>
  );
}
