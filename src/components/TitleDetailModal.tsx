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
  MEDIA_TYPE_META,
  PLATFORM_SUGGESTIONS,
  formatSeasonRanges,
  getCombinedOwnedSeasons,
  type Holding,
  type HoldingKind,
  type List,
  type MetadataCandidate,
  type Title,
} from '../domain/types';
import { CollectionService } from '../services/CollectionService';
import { MetadataSourceService } from '../services/MetadataSourceService';
import { MediaTypeIcon, PosterArt, getTitlePrimaryCreator } from './MediaHelpers';
import { ShelfLocationSelect } from './ShelfLocationSelect';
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
  const { titleId, dialogRef } = useModalDialog(onClose);
  const [showAddHolding, setShowAddHolding] = useState(false);
  const [newKind, setNewKind] = useState<HoldingKind>('digital');
  const [newPlatform, setNewPlatform] = useState(
    PLATFORM_SUGGESTIONS[title.mediaType].digital[0],
  );
  const [newShelf, setNewShelf] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newSeasons, setNewSeasons] = useState<number[]>(
    title.metadata.mediaType === 'tv' ? [1] : [],
  );

  const [showMatchDrawer, setShowMatchDrawer] = useState(false);
  const [matchQuery, setMatchQuery] = useState(title.title);
  const [candidates, setCandidates] = useState<MetadataCandidate[]>([]);
  const [matchNotice, setMatchNotice] = useState<string | undefined>();
  const [searching, setSearching] = useState(false);

  const tvMeta = title.metadata.mediaType === 'tv' ? title.metadata : undefined;
  const combinedSeasons = getCombinedOwnedSeasons(title);

  const handleToggleList = (listId: string) => {
    const exists = title.listIds.includes(listId);
    const nextListIds = exists
      ? title.listIds.filter((id) => id !== listId)
      : [...title.listIds, listId];
    onUpdate({ ...title, listIds: nextListIds });
  };

  const handleAddHolding = () => {
    if (!newPlatform.trim()) return;
    const holding: Holding = CollectionService.createHolding({
      kind: newKind,
      platformOrFormat: newPlatform.trim(),
      shelf: newKind === 'physical' && newShelf.trim() ? newShelf.trim() : undefined,
      notes: newNotes.trim() || undefined,
      ownedSeasons: tvMeta ? [...newSeasons].sort((a, b) => a - b) : undefined,
    });
    onUpdate({ ...title, holdings: [...title.holdings, holding] });
    setShowAddHolding(false);
    setNewNotes('');
    setNewShelf('');
    onNotify(`Added ${holding.kind} Holding: ${holding.platformOrFormat}`);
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
    const nextHoldings = title.holdings.map((h) => {
      if (h.id !== holdingId) return h;
      const current = h.ownedSeasons ?? [];
      const exists = current.includes(season);
      const updated = exists
        ? current.filter((s) => s !== season)
        : [...current, season].sort((a, b) => a - b);
      return { ...h, ownedSeasons: updated };
    });
    onUpdate({ ...title, holdings: nextHoldings });
  };

  const handleOpenMatch = async () => {
    setShowMatchDrawer(true);
    setSearching(true);
    setMatchNotice(undefined);
    const response = await MetadataSourceService.searchWithStatus(title.title, title.mediaType);
    setCandidates(response.candidates);
    setMatchNotice(response.notice);
    setSearching(false);
  };

  const handleRunMatchSearch = async () => {
    setSearching(true);
    setMatchNotice(undefined);
    const response = await MetadataSourceService.searchWithStatus(matchQuery, title.mediaType);
    setCandidates(response.candidates);
    setMatchNotice(response.notice);
    setSearching(false);
  };

  const handleApplyCandidate = (candidate: MetadataCandidate) => {
    onUpdate({
      ...title,
      title: candidate.title,
      year: candidate.year ?? title.year,
      coverGradient: candidate.coverGradient,
      coverAccent: candidate.coverAccent,
      coverMonogram: candidate.coverMonogram,
      metadata: candidate.metadata,
      match: {
        status: 'matched',
        source: candidate.source,
        externalId: candidate.externalId,
        confidence: candidate.confidence,
        matchedAt: new Date().toISOString(),
      },
    });
    setShowMatchDrawer(false);
    onNotify(`Matched to ${candidate.source}: ${candidate.title}`);
  };

  const handleConfirmMatch = () => {
    onUpdate({
      ...title,
      match: {
        ...title.match,
        status: 'matched',
        source: title.match.source ?? MEDIA_TYPE_META[title.mediaType].source,
        confidence: 1,
        matchedAt: new Date().toISOString(),
      },
    });
    onNotify('Match confirmed');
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge badge-neutral">
              <MediaTypeIcon mediaType={title.mediaType} size={13} />
              {MEDIA_TYPE_META[title.mediaType].singular}
            </span>
            {title.match.status === 'matched' ? (
              <span className="badge badge-physical">
                <CheckCircle2 size={12} />
                Matched · {title.match.source}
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
                  Search {MEDIA_TYPE_META[title.mediaType].source} for "{title.title}"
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
                  Searching {MEDIA_TYPE_META[title.mediaType].source}...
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
                            onClick={() => handleApplyCandidate(cand)}
                          >
                            Apply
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
                          setNewPlatform(PLATFORM_SUGGESTIONS[title.mediaType].physical[0]);
                        }}
                      >
                        Physical
                      </button>
                      <button
                        type="button"
                        className={newKind === 'digital' ? 'active' : ''}
                        onClick={() => {
                          setNewKind('digital');
                          setNewPlatform(PLATFORM_SUGGESTIONS[title.mediaType].digital[0]);
                        }}
                      >
                        Digital
                      </button>
                    </div>
                  </div>
                  <div className="field">
                    <label>Format / Platform</label>
                    <input
                      className="input"
                      list="holding-platform-options"
                      value={newPlatform}
                      onChange={(e) => setNewPlatform(e.target.value)}
                      placeholder="e.g. Steam, 4K Blu-ray, Kindle"
                    />
                    <datalist id="holding-platform-options">
                      {PLATFORM_SUGGESTIONS[title.mediaType][newKind].map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </div>
                  {newKind === 'physical' && (
                    <div className="field full">
                      <label>Shelf</label>
                      <ShelfLocationSelect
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
                      {holding.notes && (
                        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                          — {holding.notes}
                        </span>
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
                      <ShelfLocationSelect
                        value={holding.shelf ?? ''}
                        onChange={(loc) => handleUpdateHoldingShelf(holding.id, loc)}
                        options={shelves}
                        onUpdateOptions={onUpdateShelves}
                        compact
                      />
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
