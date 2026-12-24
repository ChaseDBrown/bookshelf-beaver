import { AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import type { BackupPreview } from '../../services/BackupService';

interface Props {
  label: string;
  preview: BackupPreview;
  restoring: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function RestorePreviewPanel({ label, preview, restoring, onCancel, onConfirm }: Props) {
  return (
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
        <span>Confirm Restore from {label}</span>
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
          <div style={{ fontWeight: 700, fontSize: 16 }}>{preview.counts.titles}</div>
          <div style={{ color: 'var(--text-muted)' }}>Titles</div>
        </div>
        <div className="detail-card" style={{ padding: 8, textAlign: 'center' }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{preview.counts.holdings}</div>
          <div style={{ color: 'var(--text-muted)' }}>Holdings</div>
        </div>
        <div className="detail-card" style={{ padding: 8, textAlign: 'center' }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{preview.counts.lists}</div>
          <div style={{ color: 'var(--text-muted)' }}>Lists</div>
        </div>
        <div className="detail-card" style={{ padding: 8, textAlign: 'center' }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{preview.counts.shelves}</div>
          <div style={{ color: 'var(--text-muted)' }}>Shelves</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button className="btn btn-sm" disabled={restoring} onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary btn-sm" disabled={restoring} onClick={onConfirm}>
          {restoring ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
          Confirm Restore
        </button>
      </div>
    </div>
  );
}
