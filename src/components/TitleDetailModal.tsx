import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  MATCH_REVIEW_REASON_LABELS,
  MEDIA_TYPE_META,
  PLATFORM_SUGGESTIONS,
  formatIssueRanges,
  formatSeasonRanges,
  getCombinedOwnedIssues,
  getCombinedOwnedSeasons,
  getDigitalGameStorefronts,
  getPhysicalGamePlatforms,
  getRunCoverage,
  parseIssueRange,
  type ComicRun,
  type Holding,
  type HoldingKind,
  type List,
  type MetadataCandidate,
  type Title,
} from '../domain/types';
import { CollectionService } from '../services/CollectionService';
import { getTitlePrimaryCreator } from '../domain/collectionQueries';
import { GamePlatformSelect } from './GamePlatformSelect';
import { MediaTypeIcon, PosterArt } from './MediaHelpers';
import { MetadataSourceBadge } from './MetadataSourceBadge';
import { ShelfSelect } from './ShelfSelect';
import { useMetadataSearch } from '../hooks/useMetadataSearch';
import {
  applyCandidateToTitle,
  expandAllSeasonsHoldings,
  toggleHoldingSeason,
} from '../domain/title';
import { useModalDialog } from '../hooks/useModalDialog';

export function TitleDetailModal({
  title,
  lists,
  shelves,
  onUpdateShelves,
  onClose,
  onUpdate,
  onDelete,
  onNotify,
}: {
  title: Title;
  lists: List[];
  shelves: string[];
  onUpdateShelves: (next: string[]) => void;
  onClose: () => void;
  onUpdate: (updated: Title) => void;
  onDelete: (id: string) => void;
  onNotify: (msg: string) => void;
}) {
  const { titleId, dialogRef, backdropProps } = useModalDialog(onClose);
  const gamePhysicalOptions =
    title.metadata.mediaType === 'game'
      ? getPhysicalGamePlatforms(title.metadata.platforms)
      : [];
  const holdingDigitalSuggestions =
    title.metadata.mediaType === 'game' && title.metadata.platforms.length > 0
      ? getDigitalGameStorefronts(title.metadata.platforms)
      : PLATFORM_SUGGESTIONS[title.mediaType].digital;

  const [showAddHolding, setShowAddHolding] = useState(false);
  const [newKind, setNewKind] = useState<HoldingKind>('digital');
  const [newPlatform, setNewPlatform] = useState(holdingDigitalSuggestions[0]);
  const [newShelf, setNewShelf] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newSeasons, setNewSeasons] = useState<number[]>(
    title.metadata.mediaType === 'tv' ? [1] : [],
  );
  const [newIssuesText, setNewIssuesText] = useState('');
  const [editingIssuesById, setEditingIssuesById] = useState<Record<string, string>>({});
  const [editingNotesById, setEditingNotesById] = useState<Record<string, string>>({});

  // Comic Run editor state
  const [showRunForm, setShowRunForm] = useState(false);
  const [editingRunIndex, setEditingRunIndex] = useState<number | null>(null);
  const [runLabel, setRunLabel] = useState('');
  const [runWriters, setRunWriters] = useState('');
  const [runArtists, setRunArtists] = useState('');
  const [runStartIssue, setRunStartIssue] = useState('');
  const [runEndIssue, setRunEndIssue] = useState('');

  const [showMatchDrawer, setShowMatchDrawer] = useState(false);
  const [applyingCandidateId, setApplyingCandidateId] = useState<string | null>(null);
  const {
    query: matchQuery,
    setQuery: setMatchQuery,
    searching,
    results: candidates,
    notice: matchNotice,
    runSearch,
    enrichCandidate,
  } = useMetadataSearch(title.mediaType, title.title);

  const tvMeta = title.metadata.mediaType === 'tv' ? title.metadata : undefined;
  const combinedSeasons = getCombinedOwnedSeasons(title);
  const comicMeta = title.metadata.mediaType === 'comic' ? title.metadata : undefined;
  const combinedIssues = getCombinedOwnedIssues(title);

  const handleToggleList = (listId: string) => {
    const exists = title.listIds.includes(listId);
    const nextListIds = exists
      ? title.listIds.filter((id) => id !== listId)
      : [...title.listIds, listId];
    onUpdate({ ...title, listIds: nextListIds });
  };

  const handleAddHolding = () => {
    if (!newPlatform.trim()) return;
    const parsedIssues = comicMeta ? parseIssueRange(newIssuesText) : [];
    const holding: Holding = CollectionService.createHolding({
      kind: newKind,
      platformOrFormat: newPlatform.trim(),
      shelf: newKind === 'physical' && newShelf.trim() ? newShelf.trim() : undefined,
      notes: newNotes.trim() || undefined,
      ownedSeasons: tvMeta ? [...newSeasons].sort((a, b) => a - b) : undefined,
      ...(parsedIssues.length > 0 ? { ownedIssues: parsedIssues } : {}),
    });
    onUpdate({ ...title, holdings: [...title.holdings, holding] });
    setShowAddHolding(false);
    setNewNotes('');
    setNewShelf('');
    setNewIssuesText('');
    onNotify(`Added ${holding.kind} Holding: ${holding.platformOrFormat}`);
  };

  const handleSaveHoldingNotes = (holdingId: string) => {
    if (editingNotesById[holdingId] === undefined) return;
    const trimmed = editingNotesById[holdingId].trim();
    onUpdate({
      ...title,
      holdings: title.holdings.map((h) =>
        h.id === holdingId ? { ...h, notes: trimmed || undefined } : h,
      ),
    });
    setEditingNotesById((prev) => {
      const next = { ...prev };
      delete next[holdingId];
      return next;
    });
  };

  const handleSaveHoldingIssues = (holdingId: string) => {
    const raw = editingIssuesById[holdingId] ?? '';
    const parsed = parseIssueRange(raw);
    onUpdate({
      ...title,
      holdings: title.holdings.map((h) =>
        h.id === holdingId
          ? { ...h, ownedIssues: parsed.length > 0 ? parsed : undefined }
          : h,
      ),
    });
    setEditingIssuesById((prev) => {
      const next = { ...prev };
      delete next[holdingId];
      return next;
    });
  };

  const resetRunForm = () => {
    setShowRunForm(false);
    setEditingRunIndex(null);
    setRunLabel('');
    setRunWriters('');
    setRunArtists('');
    setRunStartIssue('');
    setRunEndIssue('');
  };

  const handleOpenAddRun = () => {
    resetRunForm();
    setShowRunForm(true);
  };

  const handleOpenEditRun = (index: number, run: ComicRun) => {
    setEditingRunIndex(index);
    setRunLabel(run.label);
    setRunWriters(run.writers.join(', '));
    setRunArtists(run.artists.join(', '));
    setRunStartIssue(run.startIssue !== undefined ? String(run.startIssue) : '');
    setRunEndIssue(run.endIssue !== undefined ? String(run.endIssue) : '');
    setShowRunForm(true);
  };

  const handleSaveRun = () => {
    if (!comicMeta || !runLabel.trim()) return;
    const startNum = runStartIssue.trim() ? Number(runStartIssue) : undefined;
    const endNum = runEndIssue.trim() ? Number(runEndIssue) : undefined;
    const nextRun: ComicRun = {
      label: runLabel.trim(),
      writers: runWriters
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      artists: runArtists
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      ...(startNum !== undefined && Number.isInteger(startNum) && startNum > 0
        ? { startIssue: startNum }
        : {}),
      ...(endNum !== undefined && Number.isInteger(endNum) && endNum > 0
        ? { endIssue: endNum }
        : {}),
    };
    const nextRuns =
      editingRunIndex !== null
        ? comicMeta.runs.map((r, i) => (i === editingRunIndex ? nextRun : r))
        : [...comicMeta.runs, nextRun];
    onUpdate({
      ...title,
      metadata: {
        ...comicMeta,
        runs: nextRuns,
      },
    });
    onNotify(editingRunIndex !== null ? `Updated Run: ${nextRun.label}` : `Added Run: ${nextRun.label}`);
    resetRunForm();
  };

  const handleDeleteRun = (index: number) => {
    if (!comicMeta) return;
    const target = comicMeta.runs[index];
    onUpdate({
      ...title,
      metadata: {
        ...comicMeta,
        runs: comicMeta.runs.filter((_, i) => i !== index),
      },
    });
    if (editingRunIndex === index) {
      resetRunForm();
    }
    if (target) onNotify(`Removed Run: ${target.label}`);
  };

  const handleUpdateHoldingShelf = (holdingId: string, shelf: string) => {
    onUpdate({
      ...title,
      holdings: title.holdings.map((h) =>
        h.id === holdingId ? { ...h, shelf: shelf || undefined } : h,
      ),
    });
  };

  const handleRemoveHolding = (holdingId: string) => {
    onUpdate({
      ...title,
      holdings: title.holdings.filter((h) => h.id !== holdingId),
    });
    onNotify('Removed Holding');
  };

  const handleToggleHoldingSeason = (holdingId: string, season: number) => {
    const nextHoldings = title.holdings.map((h) =>
      h.id === holdingId ? toggleHoldingSeason(h, season) : h,
    );
    onUpdate({ ...title, holdings: nextHoldings });
  };

  const handleOpenMatch = () => {
    setShowMatchDrawer(true);
    void runSearch(title.title);
  };

  const handleRunMatchSearch = () => {
    void runSearch();
  };

  const handleApplyCandidate = async (candidate: MetadataCandidate) => {
    if (applyingCandidateId) return;
    setApplyingCandidateId(candidate.externalId);
    try {
      const { candidate: resolved, enriched } = await enrichCandidate(candidate);
      onUpdate(applyCandidateToTitle(title, resolved));
      setShowMatchDrawer(false);
      onNotify(
        enriched
          ? `Matched to ${resolved.source}: ${resolved.title}`
          : `Matched to ${resolved.source}: ${resolved.title} (full details unavailable)`,
      );
    } finally {
      setApplyingCandidateId(null);
    }
  };

  const handleConfirmMatch = () => {
    const nextHoldings =
      tvMeta && tvMeta.totalSeasons > 0
        ? expandAllSeasonsHoldings(title.holdings, tvMeta.totalSeasons)
        : title.holdings;
    const {
      reviewReasons: _clearedReasons,
      sourceRow: _clearedSource,
      ...restMatch
    } = title.match;
    onUpdate({
      ...title,
      holdings: nextHoldings,
      match: {
        ...restMatch,
        status: 'matched',
        source: title.match.source ?? MEDIA_TYPE_META[title.mediaType].source,
        confidence: 1,
        matchedAt: new Date().toISOString(),
      },
    });
    onNotify('Match confirmed');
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge badge-neutral">
              <MediaTypeIcon mediaType={title.mediaType} size={13} />
              {MEDIA_TYPE_META[title.mediaType].singular}
            </span>
            {title.match.status === 'matched' ? (
              <span className="badge badge-physical">
                <CheckCircle2 size={12} />
                Matched · <MetadataSourceBadge source={title.match.source} />
              </span>
            ) : (
              <span
                className={`badge ${
                  title.match.status === 'unmatched' ? 'badge-danger' : 'badge-warn'
                }`}
              >
                <AlertCircle size={12} />
                {title.match.status === 'unmatched' ? 'Unmatched' : 'Needs Review'}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {title.match.status === 'needs_review' && (
              <button className="btn btn-sm" onClick={handleConfirmMatch}>
                <CheckCircle2 size={13} />
                Confirm Match
              </button>
            )}
            <button className="btn btn-sm" onClick={handleOpenMatch}>
              <Sparkles size={13} />
              {title.match.status === 'matched' ? 'Fix Match' : 'Match Source'}
            </button>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {title.match.status !== 'matched' &&
            ((title.match.reviewReasons && title.match.reviewReasons.length > 0) ||
              title.match.sourceRow) && (
              <div
                className="panel"
                role="region"
                aria-label="Match review details"
                style={{
                  background: 'var(--surface-raised)',
                  borderColor:
                    title.match.status === 'unmatched' ? 'var(--danger)' : 'var(--warn)',
                }}
              >
                <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <AlertCircle
                      size={14}
                      style={{
                        color:
                          title.match.status === 'unmatched'
                            ? 'var(--danger)'
                            : 'var(--warn)',
                      }}
                    />
                    {title.match.status === 'unmatched'
                      ? 'Unmatched Import Source'
                      : 'Match Needs Review'}
                  </h3>
                  {title.match.reviewReasons && title.match.reviewReasons.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {title.match.reviewReasons.map((reason) => (
                        <span key={reason} className="badge badge-warn">
                          {MATCH_REVIEW_REASON_LABELS[reason]}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {title.match.sourceRow && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        title.match.status === 'needs_review'
                          ? 'repeat(auto-fit, minmax(220px, 1fr))'
                          : '1fr',
                      gap: 12,
                      fontSize: 13,
                    }}
                  >
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                          color: 'var(--text-muted)',
                        }}
                      >
                        Imported Source Row
                      </div>
                      <div style={{ fontWeight: 600 }}>
                        {title.match.sourceRow.title}
                        {title.match.sourceRow.year !== undefined
                          ? ` (${title.match.sourceRow.year})`
                          : ''}
                      </div>
                      {(title.match.sourceRow.creatorHint ||
                        title.match.sourceRow.publisherHint ||
                        title.match.sourceRow.isbnHint ||
                        title.match.sourceRow.platformOrFormat) && (
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                          {[
                            title.match.sourceRow.creatorHint,
                            title.match.sourceRow.publisherHint,
                            title.match.sourceRow.isbnHint
                              ? `ISBN ${title.match.sourceRow.isbnHint}`
                              : undefined,
                            title.match.sourceRow.platformOrFormat,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                      {title.match.sourceRow.notes && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {title.match.sourceRow.notes}
                        </div>
                      )}
                      {title.match.sourceRow.rawSource && (
                        <code
                          style={{
                            marginTop: 4,
                            fontSize: 11.5,
                            color: 'var(--text-secondary)',
                            wordBreak: 'break-all',
                          }}
                        >
                          {title.match.sourceRow.rawSource}
                        </code>
                      )}
                    </div>

                    {title.match.status === 'needs_review' && (
                      <div
                        style={{
                          padding: '10px 12px',
                          borderRadius: 8,
                          background: 'var(--bg-subtle)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                            color: 'var(--text-muted)',
                          }}
                        >
                          Matched Candidate
                        </div>
                        <div style={{ fontWeight: 600 }}>
                          {title.title}
                          {title.year !== undefined ? ` (${title.year})` : ''}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                          {title.match.source && (
                            <MetadataSourceBadge source={title.match.source} />
                          )}
                          {title.match.confidence !== undefined
                            ? ` · ${Math.round(title.match.confidence * 100)}% confidence`
                            : ''}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

          {/* Match / Fix Match Drawer inline */}
          {showMatchDrawer && (
            <div
              className="panel"
              style={{
                background: 'var(--surface-raised)',
                borderColor: 'var(--accent)',
              }}
            >
              <div className="panel-header">
                <h3 className="panel-title">
                  Search <MetadataSourceBadge source={MEDIA_TYPE_META[title.mediaType].source} /> for
                  &quot;{title.title}&quot;
                </h3>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowMatchDrawer(false)}
                >
                  Close
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  value={matchQuery}
                  onChange={(e) => setMatchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleRunMatchSearch()}
                  placeholder={`Search ${MEDIA_TYPE_META[title.mediaType].source}...`}
                />
                <button className="btn btn-primary" onClick={handleRunMatchSearch}>
                  <Search size={14} />
                  Search
                </button>
              </div>
              {searching ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '8px 0' }}>
                  Searching <MetadataSourceBadge source={MEDIA_TYPE_META[title.mediaType].source} />
                  ...
                </div>
              ) : (
                <>
                  {matchNotice && (
                    <div
                      role="note"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 8,
                        fontSize: 12.5,
                        color: 'var(--text-secondary)',
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <AlertCircle size={14} style={{ flexShrink: 0 }} />
                      <span>{matchNotice}</span>
                    </div>
                  )}
                  <div className="candidate-list">
                    {candidates.map((cand) => (
                      <div key={cand.externalId} className="candidate-card">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                          <PosterArt
                            gradient={cand.coverGradient}
                            accent={cand.coverAccent}
                            monogram={cand.coverMonogram}
                            mediaType={cand.mediaType}
                            imageUrl={cand.coverImageUrl}
                            alt={cand.title}
                            size="mini"
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 650, fontSize: 13.5 }}>
                              {cand.title} {cand.year ? `(${cand.year})` : ''}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                              {cand.subtitle}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                          <span className="badge badge-accent">
                            {Math.round(cand.confidence * 100)}% match
                          </span>
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={applyingCandidateId !== null}
                            onClick={() => void handleApplyCandidate(cand)}
                          >
                            {applyingCandidateId === cand.externalId ? 'Applying…' : 'Apply'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Hero */}
          <div className="detail-hero">
            <PosterArt
              gradient={title.coverGradient}
              accent={title.coverAccent}
              monogram={title.coverMonogram}
              mediaType={title.mediaType}
              caption={getTitlePrimaryCreator(title)}
              imageUrl={title.coverImageUrl}
              alt={title.title}
              size="detail"
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
              <div>
                <h2 id={titleId} className="detail-heading">{title.title}</h2>
                <div style={{ color: 'var(--text-secondary)', fontSize: 14 }}>
                  {title.year ?? 'Year unknown'} · {getTitlePrimaryCreator(title)}
                  {title.metadata.rating ? ` · ★ ${title.metadata.rating.toFixed(1)}` : ''}
                </div>
              </div>

              {title.metadata.genres.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {title.metadata.genres.map((genre) => (
                    <span key={genre} className="badge badge-neutral">
                      {genre}
                    </span>
                  ))}
                </div>
              )}

              {title.metadata.synopsis && (
                <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  {title.metadata.synopsis}
                </p>
              )}

              {/* Media-specific facts */}
              <div className="meta-facts">
                {title.metadata.mediaType === 'movie' && (
                  <>
                    <div>
                      <div className="meta-fact-label">Director</div>
                      <div className="meta-fact-value">{title.metadata.director}</div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Runtime</div>
                      <div className="meta-fact-value">
                        {title.metadata.runtimeMinutes
                          ? `${title.metadata.runtimeMinutes} min`
                          : '—'}
                      </div>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div className="meta-fact-label">Cast</div>
                      <div className="meta-fact-value">
                        {title.metadata.cast.join(', ') || '—'}
                      </div>
                    </div>
                  </>
                )}

                {title.metadata.mediaType === 'tv' && (
                  <>
                    <div>
                      <div className="meta-fact-label">Creator</div>
                      <div className="meta-fact-value">{title.metadata.creator}</div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Series Status</div>
                      <div className="meta-fact-value">
                        {title.metadata.status} ({title.metadata.totalSeasons} seasons)
                      </div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Owned Coverage</div>
                      <div className="meta-fact-value" style={{ fontWeight: 600 }}>
                        {formatSeasonRanges(combinedSeasons)} ({combinedSeasons.length}/
                        {title.metadata.totalSeasons})
                      </div>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div className="meta-fact-label">Cast</div>
                      <div className="meta-fact-value">
                        {title.metadata.cast.join(', ') || '—'}
                      </div>
                    </div>
                  </>
                )}

                {title.metadata.mediaType === 'book' && (
                  <>
                    <div>
                      <div className="meta-fact-label">Author(s)</div>
                      <div className="meta-fact-value">{title.metadata.authors.join(', ')}</div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Publisher</div>
                      <div className="meta-fact-value">{title.metadata.publisher}</div>
                    </div>
                    <div>
                      <div className="meta-fact-label">ISBN</div>
                      <div className="meta-fact-value" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                        {title.metadata.isbn ?? '—'}
                      </div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Pages</div>
                      <div className="meta-fact-value">{title.metadata.pageCount ?? '—'}</div>
                    </div>
                    {title.metadata.series && (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <div className="meta-fact-label">Series</div>
                        <div className="meta-fact-value">{title.metadata.series}</div>
                      </div>
                    )}
                  </>
                )}

                {title.metadata.mediaType === 'comic' && (
                  <>
                    <div>
                      <div className="meta-fact-label">Publisher</div>
                      <div className="meta-fact-value">
                        {title.metadata.publisher}
                        {title.metadata.imprint ? ` · ${title.metadata.imprint}` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Series Status</div>
                      <div className="meta-fact-value">
                        {title.metadata.status}
                        {title.metadata.volume ? ` · Vol. ${title.metadata.volume}` : ''}
                        {title.metadata.totalIssues
                          ? ` (${title.metadata.totalIssues} issues)`
                          : ''}
                      </div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Writer(s)</div>
                      <div className="meta-fact-value">
                        {title.metadata.writers.join(', ') || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Artist(s)</div>
                      <div className="meta-fact-value">
                        {title.metadata.artists.join(', ') || '—'}
                      </div>
                    </div>
                    {combinedIssues.length > 0 && (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <div className="meta-fact-label">Owned Coverage</div>
                        <div className="meta-fact-value" style={{ fontWeight: 600 }}>
                          {formatIssueRanges(combinedIssues)} ({combinedIssues.length}
                          {title.metadata.totalIssues
                            ? `/${title.metadata.totalIssues}`
                            : ''}{' '}
                          unique issues)
                        </div>
                      </div>
                    )}
                  </>
                )}

                {title.metadata.mediaType === 'game' && (
                  <>
                    <div>
                      <div className="meta-fact-label">Developer</div>
                      <div className="meta-fact-value">{title.metadata.developer}</div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Publisher</div>
                      <div className="meta-fact-value">{title.metadata.publisher}</div>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div className="meta-fact-label">Available Platforms</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                        {title.metadata.platforms.map((p) => (
                          <span key={p} className="badge badge-neutral">
                            {p}
                          </span>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {title.metadata.mediaType === 'music' && (
                  <>
                    <div>
                      <div className="meta-fact-label">Artist</div>
                      <div className="meta-fact-value">{title.metadata.artist}</div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Label</div>
                      <div className="meta-fact-value">{title.metadata.label}</div>
                    </div>
                    <div>
                      <div className="meta-fact-label">Tracks</div>
                      <div className="meta-fact-value">
                        {title.metadata.tracklist.length} tracks
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Holdings Section */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="panel-header">
              <div>
                <h3 className="panel-title">Holdings ({title.holdings.length})</h3>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Track physical copies and digital platforms separately under this Title.
                </div>
              </div>
              <button
                className="btn btn-sm"
                onClick={() => setShowAddHolding((v) => !v)}
              >
                <Plus size={14} />
                Add Holding
              </button>
            </div>

            {showAddHolding && (
              <div
                className="holding-card"
                style={{ borderColor: 'var(--accent)', background: 'var(--bg-subtle)' }}
              >
                <div className="form-grid">
                  <div className="field">
                    <label>Ownership Kind</label>
                    <div className="segmented" style={{ width: 'fit-content' }}>
                      <button
                        type="button"
                        className={newKind === 'physical' ? 'active' : ''}
                        onClick={() => {
                          setNewKind('physical');
                          const nextOpts =
                            gamePhysicalOptions.length > 0
                              ? gamePhysicalOptions
                              : PLATFORM_SUGGESTIONS[title.mediaType].physical;
                          if (!nextOpts.includes(newPlatform)) {
                            setNewPlatform(nextOpts[0]);
                          }
                        }}
                      >
                        Physical
                      </button>
                      <button
                        type="button"
                        className={newKind === 'digital' ? 'active' : ''}
                        onClick={() => {
                          setNewKind('digital');
                          if (!holdingDigitalSuggestions.includes(newPlatform)) {
                            setNewPlatform(holdingDigitalSuggestions[0]);
                          }
                        }}
                      >
                        Digital
                      </button>
                    </div>
                  </div>
                  <div className="field">
                    <label>
                      {newKind === 'physical' ? 'Format / Console' : 'Storefront / Library'}
                    </label>
                    {newKind === 'physical' && gamePhysicalOptions.length > 0 ? (
                      <GamePlatformSelect
                        options={gamePhysicalOptions}
                        value={newPlatform}
                        onChange={setNewPlatform}
                        ariaLabel="Format / Console"
                        placeholder="e.g. Switch, PS5, Custom edition"
                      />
                    ) : (
                      <>
                        <input
                          className="input"
                          list="holding-platform-options"
                          value={newPlatform}
                          onChange={(e) => setNewPlatform(e.target.value)}
                          placeholder="e.g. Steam, 4K Blu-ray, Kindle"
                        />
                        <datalist id="holding-platform-options">
                          {(newKind === 'digital'
                            ? holdingDigitalSuggestions
                            : PLATFORM_SUGGESTIONS[title.mediaType].physical
                          ).map((opt) => (
                            <option key={opt} value={opt} />
                          ))}
                        </datalist>
                      </>
                    )}
                  </div>
                  {newKind === 'physical' && (
                    <div className="field full">
                      <label>Shelf</label>
                      <ShelfSelect
                        value={newShelf}
                        onChange={setNewShelf}
                        options={shelves}
                        onUpdateOptions={onUpdateShelves}
                      />
                    </div>
                  )}
                  <div className="field full">
                    <label>Notes (optional)</label>
                    <input
                      className="input"
                      value={newNotes}
                      onChange={(e) => setNewNotes(e.target.value)}
                      placeholder="e.g. Steelbook, Collector's Edition, gift..."
                    />
                  </div>
                  {comicMeta && (
                    <div className="field full">
                      <label>Issues covered by this Holding (optional)</label>
                      <input
                        className="input"
                        value={newIssuesText}
                        onChange={(e) => setNewIssuesText(e.target.value)}
                        placeholder="e.g. 1-12, 14, 18-20 (leave blank for standalone)"
                      />
                    </div>
                  )}
                  {tvMeta && (
                    <div className="field full">
                      <label>Seasons covered by this Holding</label>
                      <div className="season-pills">
                        {Array.from({ length: tvMeta.totalSeasons }, (_, i) => i + 1).map((s) => {
                          const owned = newSeasons.includes(s);
                          return (
                            <button
                              key={s}
                              type="button"
                              className={`season-pill ${owned ? 'owned' : ''}`}
                              onClick={() =>
                                setNewSeasons((prev) =>
                                  prev.includes(s)
                                    ? prev.filter((x) => x !== s)
                                    : [...prev, s].sort((a, b) => a - b),
                                )
                              }
                            >
                              Season {s}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowAddHolding(false)}
                  >
                    Cancel
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={handleAddHolding}>
                    Save Holding
                  </button>
                </div>
              </div>
            )}

            <div className="holdings-list">
              {title.holdings.map((holding) => (
                <div key={holding.id} className="holding-card">
                  <div className="holding-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span
                        className={`badge ${
                          holding.kind === 'physical' ? 'badge-physical' : 'badge-digital'
                        }`}
                      >
                        {holding.kind === 'physical' ? 'Physical' : 'Digital'}
                      </span>
                      <span style={{ fontWeight: 650, fontSize: 14 }}>
                        {holding.platformOrFormat}
                      </span>
                      {holding.allSeasons && (
                        <span className="badge badge-accent">Complete Series</span>
                      )}
                    </div>
                    <button
                      className="icon-btn"
                      onClick={() => handleRemoveHolding(holding.id)}
                      title="Remove Holding"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {holding.kind === 'physical' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxWidth: 340 }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
                        Shelf
                      </div>
                      <ShelfSelect
                        value={holding.shelf ?? ''}
                        onChange={(loc) => handleUpdateHoldingShelf(holding.id, loc)}
                        options={shelves}
                        onUpdateOptions={onUpdateShelves}
                        compact
                      />
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <label
                      htmlFor={`holding-notes-${holding.id}`}
                      style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}
                    >
                      Notes
                    </label>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        id={`holding-notes-${holding.id}`}
                        className="input"
                        style={{ flex: 1, minWidth: 180, maxWidth: 420, padding: '5px 8px', fontSize: 12.5 }}
                        value={
                          editingNotesById[holding.id] !== undefined
                            ? editingNotesById[holding.id]
                            : (holding.notes ?? '')
                        }
                        onChange={(e) =>
                          setEditingNotesById((prev) => ({
                            ...prev,
                            [holding.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveHoldingNotes(holding.id);
                        }}
                        placeholder="Add notes (e.g. Steelbook, signed copy, gift...)"
                      />
                      {editingNotesById[holding.id] !== undefined && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => handleSaveHoldingNotes(holding.id)}
                        >
                          Save
                        </button>
                      )}
                    </div>
                  </div>

                  {comicMeta && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
                        Issues covered on this Holding:
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <input
                          className="input"
                          style={{ maxWidth: 260, padding: '5px 8px', fontSize: 12.5 }}
                          value={
                            editingIssuesById[holding.id] !== undefined
                              ? editingIssuesById[holding.id]
                              : holding.ownedIssues && holding.ownedIssues.length > 0
                                ? formatIssueRanges(holding.ownedIssues).replace(/#/g, '')
                                : ''
                          }
                          onChange={(e) =>
                            setEditingIssuesById((prev) => ({
                              ...prev,
                              [holding.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveHoldingIssues(holding.id);
                          }}
                          placeholder="e.g. 1-12, 14 (blank for standalone)"
                        />
                        {editingIssuesById[holding.id] !== undefined && (
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={() => handleSaveHoldingIssues(holding.id)}
                          >
                            Save
                          </button>
                        )}
                        {editingIssuesById[holding.id] === undefined &&
                          holding.ownedIssues &&
                          holding.ownedIssues.length > 0 && (
                            <span className="badge badge-neutral">
                              {holding.ownedIssues.length} issues
                            </span>
                          )}
                      </div>
                    </div>
                  )}

                  {tvMeta && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
                        Seasons owned on this Holding:
                      </div>
                      <div className="season-pills">
                        {Array.from({ length: tvMeta.totalSeasons }, (_, i) => i + 1).map((s) => {
                          const owned = (holding.ownedSeasons ?? []).includes(s);
                          return (
                            <button
                              key={s}
                              type="button"
                              className={`season-pill ${owned ? 'owned' : ''}`}
                              onClick={() => handleToggleHoldingSeason(holding.id, s)}
                            >
                              S{s}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Comic Runs */}
          {comicMeta && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="panel-header">
                <h3 className="panel-title">Creator Runs ({comicMeta.runs.length})</h3>
                <button
                  className="btn btn-sm"
                  onClick={() => (showRunForm ? resetRunForm() : handleOpenAddRun())}
                >
                  <Plus size={14} />
                  Add Run
                </button>
              </div>

              {showRunForm && (
                <div
                  className="holding-card"
                  style={{ borderColor: 'var(--accent)', background: 'var(--bg-subtle)' }}
                >
                  <div className="form-grid">
                    <div className="field full">
                      <label htmlFor="run-label-input">Run Label</label>
                      <input
                        id="run-label-input"
                        className="input"
                        value={runLabel}
                        onChange={(e) => setRunLabel(e.target.value)}
                        placeholder="e.g. Snyder & Capullo — Court of Owls"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="run-writers-input">Writer(s)</label>
                      <input
                        id="run-writers-input"
                        className="input"
                        value={runWriters}
                        onChange={(e) => setRunWriters(e.target.value)}
                        placeholder="Comma-separated"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="run-artists-input">Artist(s)</label>
                      <input
                        id="run-artists-input"
                        className="input"
                        value={runArtists}
                        onChange={(e) => setRunArtists(e.target.value)}
                        placeholder="Comma-separated"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="run-start-input">Start Issue</label>
                      <input
                        id="run-start-input"
                        className="input"
                        type="number"
                        min={1}
                        value={runStartIssue}
                        onChange={(e) => setRunStartIssue(e.target.value)}
                        placeholder="Optional"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="run-end-input">End Issue</label>
                      <input
                        id="run-end-input"
                        className="input"
                        type="number"
                        min={1}
                        value={runEndIssue}
                        onChange={(e) => setRunEndIssue(e.target.value)}
                        placeholder="Optional (blank if ongoing)"
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button className="btn btn-ghost btn-sm" onClick={resetRunForm}>
                      Cancel
                    </button>
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={!runLabel.trim()}
                      onClick={handleSaveRun}
                    >
                      {editingRunIndex !== null ? 'Save Run' : 'Add Run'}
                    </button>
                  </div>
                </div>
              )}

              {comicMeta.runs.length === 0 && !showRunForm ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  No Creator Runs added yet. Add a Run to track ownership across a specific
                  writer/artist era.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {comicMeta.runs.map((run, idx) => {
                    const coverage = getRunCoverage(combinedIssues, run);
                    const rangeLabel =
                      run.startIssue !== undefined && run.endIssue !== undefined
                        ? `#${run.startIssue}–#${run.endIssue}`
                        : run.startIssue !== undefined
                          ? `#${run.startIssue}+`
                          : undefined;
                    return (
                      <div
                        key={`${run.label}-${idx}`}
                        className="holding-card"
                        style={{
                          display: 'flex',
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ fontWeight: 650, fontSize: 13.5 }}>
                            {run.label}
                            {rangeLabel ? ` (${rangeLabel})` : ''}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            {[
                              run.writers.length > 0 ? `Writer: ${run.writers.join(', ')}` : '',
                              run.artists.length > 0 ? `Art: ${run.artists.join(', ')}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {combinedIssues.length > 0 && (
                            <span
                              className={`badge ${
                                coverage.total !== undefined && coverage.owned >= coverage.total
                                  ? 'badge-physical'
                                  : coverage.owned > 0
                                    ? 'badge-accent'
                                    : 'badge-neutral'
                              }`}
                            >
                              {coverage.total !== undefined
                                ? `${coverage.owned} / ${coverage.total} issues`
                                : `${coverage.owned} issues`}
                            </span>
                          )}
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleOpenEditRun(idx, run)}
                            aria-label={`Edit run ${run.label}`}
                          >
                            Edit
                          </button>
                          <button
                            className="icon-btn"
                            onClick={() => handleDeleteRun(idx)}
                            title="Remove Run"
                            aria-label={`Remove run ${run.label}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Music Tracklist */}
          {title.metadata.mediaType === 'music' && title.metadata.tracklist.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 className="panel-title">Tracklist</h3>
              <div className="tracklist">
                {title.metadata.tracklist.map((track) => (
                  <div key={track.trackNumber} className="track-row">
                    <span className="track-num">
                      {String(track.trackNumber).padStart(2, '0')}
                    </span>
                    <span style={{ fontWeight: 500 }}>{track.title}</span>
                    <span className="track-dur">{track.duration}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Lists */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h3 className="panel-title">Lists</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {lists.map((list) => {
                const active = title.listIds.includes(list.id);
                return (
                  <button
                    key={list.id}
                    className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                    onClick={() => handleToggleList(list.id)}
                  >
                    <span
                      className="shelf-dot"
                      style={{ background: active ? 'currentColor' : list.color }}
                    />
                    {list.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            className="btn btn-danger btn-sm"
            onClick={() => {
              onDelete(title.id);
              onClose();
            }}
          >
            <Trash2 size={14} />
            Delete Title
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
