import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  CheckCircle2,
  FileSpreadsheet,
  FolderOpen,
  GitMerge,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  MEDIA_TYPE_META,
  formatSeasonRanges,
  type ImportDraftRow,
  type ImportSourceKind,
  type MergeResolution,
  type Title,
} from '../domain/types';
import { CollectionService, generateId } from '../services/CollectionService';
import { IMPORT_SOURCE_PRESETS, ImportService } from '../services/ImportService';
import { useModalDialog } from '../hooks/useModalDialog';

function getSourceIcon(kind: ImportSourceKind) {
  if (kind === 'calibre_library') return <BookMarked size={18} />;
  if (kind === 'mp3_folder') return <FolderOpen size={18} />;
  return <FileSpreadsheet size={18} />;
}

export function ImportWizardModal({
  existingTitles,
  onClose,
  onCommit,
}: {
  existingTitles: Title[];
  onClose: () => void;
  onCommit: (nextTitles: Title[], summary: string) => void;
}) {
  const { titleId, dialogRef } = useModalDialog(onClose);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sourceKind, setSourceKind] = useState<ImportSourceKind>('movies_tv_csv');
  const [rows, setRows] = useState<ImportDraftRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [importPath, setImportPath] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPreset = IMPORT_SOURCE_PRESETS.find((p) => p.kind === sourceKind)!;

  const handleLoadSample = (kind: ImportSourceKind = sourceKind) => {
    setSourceKind(kind);
    setScanError(null);
    const parsed = ImportService.loadSamplePreset(kind, existingTitles);
    setRows(parsed);
    setFileName(`sample-${kind}`);
    setStep(2);
  };

  const handleScanLocalSource = async () => {
    const trimmed = importPath.trim();
    if (!trimmed) {
      setScanError(
        sourceKind === 'calibre_library'
          ? 'Enter a Calibre library folder or metadata.db path.'
          : 'Enter a local folder path containing MP3 files.',
      );
      return;
    }

    setScanning(true);
    setScanError(null);
    try {
      const parsed =
        sourceKind === 'calibre_library'
          ? await ImportService.importFromCalibrePath(trimmed, existingTitles)
          : await ImportService.importFromMp3Folder(trimmed, existingTitles);
      setRows(parsed);
      setFileName(trimmed);
      setStep(2);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Scan failed. Please check the path.');
    } finally {
      setScanning(false);
    }
  };

  const handleCsvFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const parsed = ImportService.parseCsvText(sourceKind, text, existingTitles);
      setRows(parsed);
      setFileName(file.name);
      setStep(2);
    };
    reader.readAsText(file);
  };

  const handleSetResolution = (rowId: string, resolution: MergeResolution) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, resolution } : r)));
  };

  const activeRows = rows.filter((r) => r.resolution !== 'skip');
  const mergeCount = rows.filter(
    (r) => r.existingTitleId && r.resolution === 'attach_holding',
  ).length;
  const createCount = rows.filter((r) => r.resolution === 'create_new').length;
  const matchedCount = rows.filter(
    (r) => r.resolution === 'create_new' && r.autoMatchCandidate,
  ).length;

  const handleCommit = () => {
    const nextTitles = [...existingTitles];
    let merged = 0;
    let created = 0;

    for (const row of rows) {
      if (row.resolution === 'skip') continue;

      const holding = CollectionService.createHolding({
        kind: row.holdingKind,
        platformOrFormat: row.platformOrFormat,
        notes: row.notes,
        ownedSeasons: row.ownedSeasons,
      });

      if (row.resolution === 'attach_holding' && row.existingTitleId) {
        const idx = nextTitles.findIndex((t) => t.id === row.existingTitleId);
        if (idx >= 0) {
          nextTitles[idx] = {
            ...nextTitles[idx],
            holdings: [...nextTitles[idx].holdings, holding],
          };
          merged++;
          continue;
        }
      }

      const cand = row.autoMatchCandidate;
      const mono =
        cand?.coverMonogram ??
        (row.title
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('') || 'IMP');

      const newTitle: Title = {
        id: generateId('title'),
        mediaType: row.mediaType,
        title: cand?.title ?? row.title,
        year: cand?.year ?? row.year,
        coverGradient:
          cand?.coverGradient ?? 'linear-gradient(155deg, #4b627a 0%, #24303e 62%, #131820 100%)',
        coverAccent: cand?.coverAccent ?? '#d6e6f5',
        coverMonogram: mono,
        match: cand
          ? {
              status: cand.confidence >= 0.85 ? 'matched' : 'needs_review',
              source: cand.source,
              externalId: cand.externalId,
              confidence: cand.confidence,
              matchedAt: new Date().toISOString(),
            }
          : { status: 'unmatched' },
        holdings: [holding],
        listIds: [],
        metadata:
          cand?.metadata ??
          (row.mediaType === 'movie'
            ? {
                mediaType: 'movie',
                director: row.creatorHint ?? 'Unknown',
                cast: [],
                genres: [],
                synopsis: '',
              }
            : row.mediaType === 'tv'
              ? {
                  mediaType: 'tv',
                  creator: row.creatorHint ?? 'Unknown',
                  cast: [],
                  totalSeasons: Math.max(...(row.ownedSeasons ?? [1]), 3),
                  status: 'Unknown',
                  genres: [],
                  synopsis: '',
                }
              : row.mediaType === 'book'
                ? {
                    mediaType: 'book',
                    authors: [row.creatorHint ?? 'Unknown'],
                    publisher: row.publisherHint ?? 'Unknown',
                    ...(row.isbnHint ? { isbn: row.isbnHint } : {}),
                    genres: [],
                    synopsis: '',
                  }
                : row.mediaType === 'game'
                  ? {
                      mediaType: 'game',
                      developer: row.creatorHint ?? 'Unknown',
                      publisher: 'Unknown',
                      platforms: [row.platformOrFormat],
                      genres: [],
                      synopsis: '',
                    }
                  : {
                      mediaType: 'music',
                      artist: row.creatorHint ?? 'Unknown',
                      label: 'Unknown',
                      genres: [],
                      tracklist: row.tracklistHint ?? [],
                    }),
        addedAt: new Date().toISOString(),
      };

      nextTitles.unshift(newTitle);
      created++;
    }

    onCommit(
      nextTitles,
      `Imported ${created} new Title${created === 1 ? '' : 's'} and merged ${merged} Holding${merged === 1 ? '' : 's'}`,
    );
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 id={titleId} className="modal-title">Import Media</h2>
            <div className="stepper" style={{ marginTop: 4 }}>
              <span className={`step-dot ${step === 1 ? 'active' : 'done'}`}>
                1. Source
              </span>
              <span>→</span>
              <span className={`step-dot ${step === 2 ? 'active' : step > 2 ? 'done' : ''}`}>
                2. Preview & Smart Merge
              </span>
              <span>→</span>
              <span className={`step-dot ${step === 3 ? 'active' : ''}`}>
                3. Confirm Match
              </span>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {step === 1 && (
            <>
              <div className="source-grid">
                {IMPORT_SOURCE_PRESETS.map((preset) => (
                  <button
                    key={preset.kind}
                    className={`source-card ${sourceKind === preset.kind ? 'selected' : ''}`}
                    onClick={() => {
                      setSourceKind(preset.kind);
                      setScanError(null);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--accent)' }}>
                      {getSourceIcon(preset.kind)}
                      <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>
                        {preset.label}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                      {preset.mediaTypeHint}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {preset.description}
                    </div>
                  </button>
                ))}
              </div>

              <div className="dropzone">
                <Upload size={22} style={{ color: 'var(--accent)' }} />
                {selectedPreset.acceptsCsv ? (
                  <>
                    <div style={{ fontWeight: 650 }}>
                      Upload a {selectedPreset.label} file — or try a sample preset
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      Columns: {selectedPreset.sampleCsvHeader}
                    </div>
                    <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,text/csv"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleCsvFile(file);
                        }}
                      />
                      <button className="btn" onClick={() => fileInputRef.current?.click()}>
                        Choose CSV File
                      </button>
                      <button className="btn btn-primary" onClick={() => handleLoadSample()}>
                        <Sparkles size={14} />
                        Load Sample {selectedPreset.label}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ fontWeight: 650 }}>
                      {selectedPreset.kind === 'calibre_library'
                        ? 'Scan a local Calibre library (metadata.db)'
                        : 'Scan a local MP3 folder (ID3 tags grouped into Albums)'}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)', maxWidth: 520 }}>
                      {selectedPreset.kind === 'calibre_library'
                        ? 'Enter the path to your Calibre library folder or directly to metadata.db (opened read-only).'
                        : 'Enter the path to a folder of MP3 files. Subfolders are scanned recursively and grouped by album.'}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        marginTop: 8,
                        width: '100%',
                        maxWidth: 540,
                        flexWrap: 'wrap',
                        justifyContent: 'center',
                      }}
                    >
                      <input
                        className="input"
                        style={{ flex: '1 1 280px', minWidth: 220 }}
                        aria-label={
                          selectedPreset.kind === 'calibre_library'
                            ? 'Calibre library path'
                            : 'MP3 folder path'
                        }
                        placeholder={
                          selectedPreset.kind === 'calibre_library'
                            ? '/path/to/Calibre Library or metadata.db'
                            : '/path/to/Music/Albums'
                        }
                        value={importPath}
                        onChange={(e) => {
                          setImportPath(e.target.value);
                          if (scanError) setScanError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleScanLocalSource();
                          }
                        }}
                      />
                      <button
                        className="btn btn-primary"
                        disabled={scanning}
                        onClick={() => void handleScanLocalSource()}
                      >
                        <FolderOpen size={14} />
                        {scanning
                          ? 'Scanning...'
                          : selectedPreset.kind === 'calibre_library'
                            ? 'Scan Library'
                            : 'Scan Folder'}
                      </button>
                    </div>
                    {scanError && (
                      <div
                        role="alert"
                        style={{
                          fontSize: 12.5,
                          color: 'var(--danger, #e5534b)',
                          maxWidth: 540,
                          marginTop: 4,
                        }}
                      >
                        {scanError}
                      </div>
                    )}
                    <button
                      className="btn btn-ghost"
                      style={{ marginTop: 6 }}
                      onClick={() => handleLoadSample()}
                    >
                      <Sparkles size={14} />
                      Run Sample {selectedPreset.label}
                    </button>
                  </>
                )}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 650, fontSize: 14 }}>
                    Previewing {rows.length} rows from <code>{fileName}</code>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    Existing Titles default to <strong>Smart Merge</strong> (attaches the new Holding without duplicating the Title).
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <span className="badge badge-accent">{mergeCount} merge</span>
                  <span className="badge badge-physical">{createCount} new</span>
                </div>
              </div>

              {rows.length === 0 ? (
                <div className="empty-state">
                  No rows found in that CSV. Make sure it has a header row and at least one data row.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Title</th>
                        <th>Holding</th>
                        <th>Detected Match</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id} style={{ cursor: 'default' }}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{row.title}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              {MEDIA_TYPE_META[row.mediaType].singular}
                              {row.year ? ` · ${row.year}` : ''}
                              {row.ownedSeasons ? ` · ${formatSeasonRanges(row.ownedSeasons)}` : ''}
                              {row.trackCountHint ? ` · ${row.trackCountHint} tracks` : ''}
                            </div>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                row.holdingKind === 'physical' ? 'badge-physical' : 'badge-digital'
                              }`}
                            >
                              {row.platformOrFormat}
                            </span>
                          </td>
                          <td>
                            {row.existingTitleId ? (
                              <span className="badge badge-accent">
                                <GitMerge size={11} />
                                Existing: {row.existingTitleName}
                              </span>
                            ) : row.autoMatchCandidate ? (
                              <span className="badge badge-physical">
                                <CheckCircle2 size={11} />
                                {row.autoMatchCandidate.source} ({Math.round(row.autoMatchCandidate.confidence * 100)}%)
                              </span>
                            ) : (
                              <span className="badge badge-warn">Unmatched (manual later)</span>
                            )}
                          </td>
                          <td>
                            <select
                              className="select-pill"
                              value={row.resolution}
                              onChange={(e) =>
                                handleSetResolution(row.id, e.target.value as MergeResolution)
                              }
                            >
                              {row.existingTitleId && (
                                <option value="attach_holding">Attach Holding to existing</option>
                              )}
                              <option value="create_new">Create new Title</option>
                              <option value="skip">Skip row</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="stats-grid">
                <div className="stat-card">
                  <div className="stat-label">New Titles</div>
                  <div className="stat-value">{createCount}</div>
                  <div className="stat-foot">{matchedCount} auto-matched to sources</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Merged Holdings</div>
                  <div className="stat-value">{mergeCount}</div>
                  <div className="stat-foot">Attached to existing Titles</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Skipped</div>
                  <div className="stat-value">{rows.length - activeRows.length}</div>
                  <div className="stat-foot">Excluded from this import</div>
                </div>
              </div>
              <div className="panel" style={{ background: 'var(--bg-subtle)' }}>
                <div style={{ fontWeight: 650, fontSize: 13.5 }}>Ready to commit</div>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                  Your collection will update immediately and persist in browser storage. You can review or change any Metadata Source match afterward from a Title’s detail view.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {step > 1 && (
              <button className="btn btn-ghost" onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}>
                <ArrowLeft size={14} />
                Back
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            {step === 2 && (
              <button
                className="btn btn-primary"
                disabled={activeRows.length === 0}
                onClick={() => setStep(3)}
                style={{ opacity: activeRows.length > 0 ? 1 : 0.5 }}
              >
                Review Summary
                <ArrowRight size={14} />
              </button>
            )}
            {step === 3 && (
              <button className="btn btn-primary" onClick={handleCommit}>
                <CheckCircle2 size={14} />
                Import {activeRows.length} {activeRows.length === 1 ? 'Item' : 'Items'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
