import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  CheckCircle2,
  FileSpreadsheet,
  FolderOpen,
  GitMerge,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  MEDIA_TYPE_META,
  formatIssueRanges,
  formatSeasonRanges,
  type ImportDraftRow,
  type ImportSourceKind,
  type List,
  type MergeResolution,
  type Title,
} from '../domain/types';
import { IMPORT_SOURCE_PRESETS, ImportService } from '../services/ImportService';
import { SettingsService } from '../services/SettingsService';
import { useModalDialog } from '../hooks/useModalDialog';
import { MetadataSourceBadge } from './MetadataSourceBadge';

function getSourceIcon(kind: ImportSourceKind) {
  if (kind === 'calibre_library') return <BookMarked size={18} />;
  if (kind === 'mp3_folder' || kind === 'cbz_folder') return <FolderOpen size={18} />;
  return <FileSpreadsheet size={18} />;
}

export function ImportWizardModal({
  existingTitles,
  existingLists,
  demoMode,
  onClose,
  onCommit,
}: {
  existingTitles: Title[];
  existingLists: List[];
  demoMode: boolean;
  onClose: () => void;
  onCommit: (nextTitles: Title[], nextLists: List[], summary: string) => void;
}) {
  const { titleId, dialogRef, backdropProps } = useModalDialog(onClose);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sourceKind, setSourceKind] = useState<ImportSourceKind>('movies_csv');
  const [rows, setRows] = useState<ImportDraftRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [matchProgress, setMatchProgress] = useState<{
    completed: number;
    total: number;
    running: boolean;
  } | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);
  const matchAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPreset = IMPORT_SOURCE_PRESETS.find((p) => p.kind === sourceKind)!;

  const cancelMatching = () => {
    matchAbortRef.current?.abort();
    matchAbortRef.current = null;
    setMatchProgress((prev) => (prev ? { ...prev, running: false } : null));
  };

  useEffect(() => {
    return () => {
      matchAbortRef.current?.abort();
    };
  }, []);

  const startLiveTmdbMatching = (draftRows: ImportDraftRow[]) => {
    cancelMatching();
    setMatchError(null);
    if (!SettingsService.getTmdbApiKey()) {
      setMatchProgress(null);
      return;
    }

    const eligibleKeys = new Set<string>();
    for (const row of draftRows) {
      if ((row.mediaType === 'movie' || row.mediaType === 'tv') && !row.existingTitleId) {
        eligibleKeys.add(`${row.mediaType}::${row.title.toLowerCase()}::${row.year ?? ''}`);
      }
    }
    if (eligibleKeys.size === 0) {
      setMatchProgress(null);
      return;
    }

    const controller = new AbortController();
    matchAbortRef.current = controller;
    setMatchProgress({ completed: 0, total: eligibleKeys.size, running: true });

    void ImportService.matchImportedRowsWithTmdb(draftRows, {
      signal: controller.signal,
      onGroupResult: ({ rowIds, candidate, reviewReasons, completed, total }) => {
        if (controller.signal.aborted) return;
        const idSet = new Set(rowIds);
        setRows((prev) =>
          prev.map((row) =>
            idSet.has(row.id)
              ? {
                  ...row,
                  autoMatchCandidate: candidate,
                  autoMatchReviewReasons: reviewReasons,
                }
              : row,
          ),
        );
        setMatchProgress({ completed, total, running: completed < total });
      },
    }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.authErrorNotice) {
        setMatchError(result.authErrorNotice);
      }
      setMatchProgress((prev) =>
        prev ? { completed: result.completed, total: result.total, running: false } : null,
      );
    });
  };

  const enterPreviewStep = (parsed: ImportDraftRow[], label: string) => {
    setRows(parsed);
    setFileName(label);
    setStep(2);
    startLiveTmdbMatching(parsed);
  };

  const handleLoadSample = (kind: ImportSourceKind = sourceKind) => {
    if (!demoMode) return;
    setSourceKind(kind);
    setScanError(null);
    const parsed = ImportService.loadSamplePreset(kind, existingTitles);
    enterPreviewStep(parsed, `sample-${kind}`);
  };

  const handleFolderSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const firstPath = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath;
    const folderLabel = firstPath?.split('/')[0] || 'selected folder';

    setScanning(true);
    setScanError(null);
    try {
      const parsed =
        sourceKind === 'calibre_library'
          ? await ImportService.importCalibreFiles(files, existingTitles)
          : sourceKind === 'cbz_folder'
            ? await ImportService.importComicFiles(files, existingTitles)
            : await ImportService.importMp3Files(files, existingTitles);
      enterPreviewStep(parsed, folderLabel);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Folder scan failed.');
    } finally {
      setScanning(false);
      if (folderInputRef.current) folderInputRef.current.value = '';
    }
  };

  const handleCsvFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const parsed = ImportService.parseCsvText(sourceKind, text, existingTitles);
      enterPreviewStep(parsed, file.name);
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
    const {
      titles: nextTitles,
      lists: nextLists,
      created,
      merged,
    } = ImportService.commitImport(existingTitles, rows, existingLists);
    const createdLists = nextLists.length - existingLists.length;
    const summary =
      createdLists > 0
        ? `Imported ${created} new Title${created === 1 ? '' : 's'}, merged ${merged} Holding${merged === 1 ? '' : 's'}, and created ${createdLists} new List${createdLists === 1 ? '' : 's'}`
        : `Imported ${created} new Title${created === 1 ? '' : 's'} and merged ${merged} Holding${merged === 1 ? '' : 's'}`;

    onCommit(nextTitles, nextLists, summary);
    onClose();
  };

  return (
    <div className="modal-backdrop" {...backdropProps}>
      <div
        ref={dialogRef}
        className="modal-card wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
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
                      {demoMode
                        ? `Upload a ${selectedPreset.label} file — or try a sample preset`
                        : `Upload a ${selectedPreset.label} file`}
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
                      <button
                        className={demoMode ? 'btn' : 'btn btn-primary'}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Choose CSV File
                      </button>
                      {demoMode && (
                        <button className="btn btn-primary" onClick={() => handleLoadSample()}>
                          <Sparkles size={14} />
                          Load Sample {selectedPreset.label}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ fontWeight: 650 }}>
                      {selectedPreset.kind === 'calibre_library'
                        ? 'Choose a Calibre library folder (metadata.opf)'
                        : 'Choose a music folder (audio tags grouped into Albums)'}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)', maxWidth: 520 }}>
                      {selectedPreset.kind === 'calibre_library'
                        ? 'Select your Calibre library folder. Files are read locally in your browser to parse metadata.opf XML files — nothing is uploaded.'
                        : 'Select a folder containing audio files (.mp3, .m4a, .flac, .ogg, .wav). Tags are read locally in your browser and grouped into Albums.'}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        marginTop: 8,
                        justifyContent: 'center',
                        flexWrap: 'wrap',
                      }}
                    >
                      <input
                        ref={folderInputRef}
                        type="file"
                        multiple
                        {...({ webkitdirectory: '' } as Record<string, string>)}
                        style={{ display: 'none' }}
                        aria-label={
                          selectedPreset.kind === 'calibre_library'
                            ? 'Choose Calibre library folder'
                            : selectedPreset.kind === 'cbz_folder'
                              ? 'Choose comic archive folder'
                              : 'Choose music folder'
                        }
                        onChange={(e) => void handleFolderSelected(e.target.files)}
                      />
                      <button
                        className="btn btn-primary"
                        disabled={scanning}
                        onClick={() => folderInputRef.current?.click()}
                      >
                        <FolderOpen size={14} />
                        {scanning
                          ? 'Scanning...'
                          : selectedPreset.kind === 'calibre_library'
                            ? 'Choose Calibre Folder'
                            : selectedPreset.kind === 'cbz_folder'
                              ? 'Choose Comic Folder'
                              : 'Choose Music Folder'}
                      </button>
                    </div>
                    {scanError && (
                      <div
                        role="alert"
                        style={{
                          fontSize: 12.5,
                          color: 'var(--danger)',
                          maxWidth: 540,
                          marginTop: 4,
                        }}
                      >
                        {scanError}
                      </div>
                    )}
                    {demoMode && (
                      <button
                        className="btn btn-ghost"
                        style={{ marginTop: 6 }}
                        onClick={() => handleLoadSample()}
                      >
                        <Sparkles size={14} />
                        Run Sample {selectedPreset.label}
                      </button>
                    )}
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
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  {matchProgress?.running && (
                    <span className="badge badge-neutral" aria-live="polite">
                      <Loader2 size={11} className="spin" />
                      Matching with <MetadataSourceBadge source="TMDB" />:{' '}
                      {matchProgress.completed} / {matchProgress.total}
                    </span>
                  )}
                  <span className="badge badge-accent">{mergeCount} merge</span>
                  <span className="badge badge-physical">{createCount} new</span>
                </div>
              </div>

              {matchError && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--surface-hover)',
                    color: 'var(--danger)',
                    fontSize: 12.5,
                  }}
                >
                  <AlertCircle size={14} style={{ flexShrink: 0 }} />
                  <span>{matchError}</span>
                </div>
              )}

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
                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>{row.title}</span>
                              {row.allSeasons && (
                                <span className="badge badge-accent">Complete Series</span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              {MEDIA_TYPE_META[row.mediaType].singular}
                              {row.year ? ` · ${row.year}` : ''}
                              {row.ownedSeasons ? ` · ${formatSeasonRanges(row.ownedSeasons)}` : ''}
                              {row.ownedIssues && row.ownedIssues.length > 0
                                ? ` · ${formatIssueRanges(row.ownedIssues)}`
                                : ''}
                              {row.trackCountHint ? ` · ${row.trackCountHint} tracks` : ''}
                            </div>
                            {row.listNames && row.listNames.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                                {row.listNames.map((name) => (
                                  <span key={name} className="badge badge-neutral">
                                    {name}
                                  </span>
                                ))}
                              </div>
                            )}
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
                              <span
                                className={`badge ${
                                  row.autoMatchReviewReasons?.length
                                    ? 'badge-warn'
                                    : 'badge-physical'
                                }`}
                              >
                                <CheckCircle2 size={11} />
                                <MetadataSourceBadge source={row.autoMatchCandidate.source} /> (
                                {Math.round(row.autoMatchCandidate.confidence * 100)}%)
                                {row.autoMatchReviewReasons?.length ? ' · Review' : ''}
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
              <button
                className="btn btn-ghost"
                onClick={() => {
                  if (step === 2) cancelMatching();
                  setStep((s) => (s - 1) as 1 | 2 | 3);
                }}
              >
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
