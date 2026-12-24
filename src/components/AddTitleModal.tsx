import { useState } from 'react';
import { AlertCircle, Plus, Search, Sparkles, X } from 'lucide-react';
import { assembleTitle } from '../domain/title';
import {
  getDigitalGameStorefronts,
  getPhysicalGamePlatforms,
  MEDIA_TYPE_META,
  PLATFORM_SUGGESTIONS,
  parseIssueRange,
  type MediaType,
  type MetadataCandidate,
  type Title,
} from '../domain/types';
import { CollectionService } from '../services/CollectionService';
import { generateId } from '../services/id';
import { GamePlatformSelect } from './GamePlatformSelect';
import { PosterArt } from './MediaHelpers';
import { MetadataSourceBadge } from './MetadataSourceBadge';
import { ShelfSelect } from './ShelfSelect';
import { useMetadataSearch } from '../hooks/useMetadataSearch';
import { useModalDialog } from '../hooks/useModalDialog';

const MEDIA_TYPES: MediaType[] = ['movie', 'tv', 'book', 'comic', 'game', 'music'];

export function AddTitleModal({
  defaultMediaType = 'movie',
  shelves,
  onUpdateShelves,
  onClose,
  onCreate,
}: {
  defaultMediaType?: MediaType;
  shelves: string[];
  onUpdateShelves: (next: string[]) => void;
  onClose: () => void;
  onCreate: (title: Title, options?: { detailsUnavailable?: boolean }) => void;
}) {
  const { titleId, dialogRef } = useModalDialog(onClose);
  const [tab, setTab] = useState<'search' | 'manual'>('search');
  const [mediaType, setMediaType] = useState<MediaType>(defaultMediaType);

  // Search tab state
  const {
    query,
    setQuery,
    searching,
    results,
    notice: searchNotice,
    runSearch,
    enrichCandidate,
    reset: resetSearch,
  } = useMetadataSearch(mediaType);
  const [selectedCandidate, setSelectedCandidate] = useState<MetadataCandidate | null>(null);
  const [enriching, setEnriching] = useState(false);

  // Separate Physical & Digital Holding state so both can be entered simultaneously
  const [hasPhysical, setHasPhysical] = useState(true);
  const [physicalFormat, setPhysicalFormat] = useState(
    PLATFORM_SUGGESTIONS[defaultMediaType].physical[0],
  );
  const [physicalShelf, setPhysicalShelf] = useState('');
  const [physicalNotes, setPhysicalNotes] = useState('');
  const [physicalIssuesText, setPhysicalIssuesText] = useState('');

  const [hasDigital, setHasDigital] = useState(false);
  const [digitalPlatform, setDigitalPlatform] = useState(
    PLATFORM_SUGGESTIONS[defaultMediaType].digital[0],
  );
  const [digitalNotes, setDigitalNotes] = useState('');
  const [digitalIssuesText, setDigitalIssuesText] = useState('');

  // Manual form state
  const [manualTitle, setManualTitle] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualCreator, setManualCreator] = useState('');
  const [manualPublisher, setManualPublisher] = useState('');
  const [manualArtists, setManualArtists] = useState('');
  const [manualVolume, setManualVolume] = useState('');
  const [manualTotalIssues, setManualTotalIssues] = useState('');

  const handleMediaTypeChange = (next: MediaType) => {
    setMediaType(next);
    setPhysicalFormat(PLATFORM_SUGGESTIONS[next].physical[0]);
    setDigitalPlatform(PLATFORM_SUGGESTIONS[next].digital[0]);
    setSelectedCandidate(null);
    resetSearch();
  };

  const selectedGamePlatforms =
    tab === 'search' &&
    mediaType === 'game' &&
    selectedCandidate?.metadata.mediaType === 'game'
      ? selectedCandidate.metadata.platforms
      : undefined;
  const gamePhysicalOptions = selectedGamePlatforms
    ? getPhysicalGamePlatforms(selectedGamePlatforms)
    : [];
  const digitalSuggestions = selectedGamePlatforms
    ? getDigitalGameStorefronts(selectedGamePlatforms)
    : PLATFORM_SUGGESTIONS[mediaType].digital;

  const handleSelectCandidate = (cand: MetadataCandidate) => {
    setSelectedCandidate(cand);
    if (cand.metadata.mediaType === 'game') {
      const physicalOpts = getPhysicalGamePlatforms(cand.metadata.platforms);
      if (physicalOpts.length > 0 && !physicalOpts.includes(physicalFormat)) {
        setPhysicalFormat(physicalOpts[0]);
      }
      const digitalOpts = getDigitalGameStorefronts(cand.metadata.platforms);
      if (digitalOpts.length > 0 && !digitalOpts.includes(digitalPlatform)) {
        setDigitalPlatform(digitalOpts[0]);
      }
    }
  };

  const buildInitialHoldings = (defaultSeasons?: number[]) => {
    const list = [];
    const physicalIssues =
      mediaType === 'comic' ? parseIssueRange(physicalIssuesText) : [];
    const digitalIssues =
      mediaType === 'comic' ? parseIssueRange(digitalIssuesText) : [];
    if (hasPhysical && physicalFormat.trim()) {
      list.push(
        CollectionService.createHolding({
          kind: 'physical',
          platformOrFormat: physicalFormat.trim(),
          shelf: physicalShelf.trim() || undefined,
          notes: physicalNotes.trim() || undefined,
          ownedSeasons: defaultSeasons,
          ...(physicalIssues.length > 0 ? { ownedIssues: physicalIssues } : {}),
        }),
      );
    }
    if (hasDigital && digitalPlatform.trim()) {
      list.push(
        CollectionService.createHolding({
          kind: 'digital',
          platformOrFormat: digitalPlatform.trim(),
          notes: digitalNotes.trim() || undefined,
          ownedSeasons: defaultSeasons,
          ...(digitalIssues.length > 0 ? { ownedIssues: digitalIssues } : {}),
        }),
      );
    }
    return list;
  };

  const hasValidHolding =
    (hasPhysical && physicalFormat.trim().length > 0) ||
    (hasDigital && digitalPlatform.trim().length > 0);

  const handleSearch = () => {
    void runSearch();
  };

  const handleCreateFromCandidate = async () => {
    if (!selectedCandidate || !hasValidHolding || enriching) return;
    setEnriching(true);
    try {
      const { candidate: resolved, enriched } = await enrichCandidate(selectedCandidate);
      const defaultSeasons =
        resolved.metadata.mediaType === 'tv'
          ? Array.from({ length: resolved.metadata.totalSeasons }, (_, i) => i + 1)
          : undefined;
      const holdings = buildInitialHoldings(defaultSeasons);
      const newTitle = assembleTitle({
        id: generateId('title'),
        mediaType: resolved.mediaType,
        title: resolved.title,
        candidate: resolved,
        holdings,
      });
      onCreate(newTitle, enriched ? undefined : { detailsUnavailable: true });
      onClose();
    } finally {
      setEnriching(false);
    }
  };

  const handleCreateManual = () => {
    if (!manualTitle.trim() || !hasValidHolding) return;
    const ownedSeasons = mediaType === 'tv' ? [1] : undefined;
    const holdings = buildInitialHoldings(ownedSeasons);
    const firstPlatform = holdings[0]?.platformOrFormat ?? 'Unknown';
    const yearNum = Number(manualYear);
    const volumeNum = Number(manualVolume);
    const totalIssuesNum = Number(manualTotalIssues);
    const writers = manualCreator
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const artists = manualArtists
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const newTitle = assembleTitle({
      id: generateId('title'),
      mediaType,
      title: manualTitle,
      year: Number.isFinite(yearNum) && yearNum > 1800 ? yearNum : undefined,
      holdings,
      metadataHints: {
        creator: manualCreator,
        writers: writers.length > 0 ? writers : undefined,
        artists: artists.length > 0 ? artists : undefined,
        publisher: manualPublisher.trim() || undefined,
        volume:
          Number.isInteger(volumeNum) && volumeNum > 0 ? volumeNum : undefined,
        totalIssues:
          Number.isInteger(totalIssuesNum) && totalIssuesNum > 0
            ? totalIssuesNum
            : undefined,
        platforms: [firstPlatform],
        ownedSeasons,
      },
    });
    onCreate(newTitle);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id={titleId} className="modal-title">Add Title</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="tabs">
            <button
              className={`tab-btn ${tab === 'search' ? 'active' : ''}`}
              onClick={() => setTab('search')}
            >
              <Sparkles size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
              Search to Add
            </button>
            <button
              className={`tab-btn ${tab === 'manual' ? 'active' : ''}`}
              onClick={() => setTab('manual')}
            >
              <Plus size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
              Add Manually
            </button>
          </div>

          <div className="field">
            <label>Media Type</label>
            <div className="segmented" style={{ width: 'fit-content', flexWrap: 'wrap' }}>
              {MEDIA_TYPES.map((mt) => (
                <button
                  key={mt}
                  type="button"
                  className={mediaType === mt ? 'active' : ''}
                  onClick={() => handleMediaTypeChange(mt)}
                >
                  {MEDIA_TYPE_META[mt].singular}
                </button>
              ))}
            </div>
          </div>

          {tab === 'search' ? (
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                  placeholder={`Search ${MEDIA_TYPE_META[mediaType].source} (leave blank to browse samples)...`}
                />
                <button className="btn btn-primary" onClick={handleSearch}>
                  <Search size={14} />
                  Search
                </button>
              </div>

              {searching ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Searching <MetadataSourceBadge source={MEDIA_TYPE_META[mediaType].source} />...
                </div>
              ) : (
                <>
                  {searchNotice && (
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
                      <span>{searchNotice}</span>
                    </div>
                  )}
                  {results.length > 0 ? (
                    <div className="candidate-list">
                      {results.map((cand) => {
                        const isSelected = selectedCandidate?.externalId === cand.externalId;
                        return (
                          <div
                            key={cand.externalId}
                            className="candidate-card"
                            style={{
                              cursor: 'pointer',
                              borderColor: isSelected ? 'var(--accent)' : undefined,
                              background: isSelected ? 'var(--accent-soft)' : undefined,
                            }}
                            onClick={() => handleSelectCandidate(cand)}
                          >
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
                            <span className="badge badge-accent">
                              {isSelected ? 'Selected' : `${Math.round(cand.confidence * 100)}%`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <div className="form-grid">
              <div className="field full">
                <label>Title</label>
                <input
                  className="input"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder={`Enter ${MEDIA_TYPE_META[mediaType].singular.toLowerCase()} title`}
                />
              </div>
              <div className="field">
                <label>
                  {mediaType === 'movie'
                    ? 'Director'
                    : mediaType === 'tv'
                      ? 'Creator'
                      : mediaType === 'book'
                        ? 'Author'
                        : mediaType === 'comic'
                          ? 'Writer(s)'
                          : mediaType === 'game'
                            ? 'Developer'
                            : 'Artist'}
                </label>
                <input
                  className="input"
                  value={manualCreator}
                  onChange={(e) => setManualCreator(e.target.value)}
                  placeholder={mediaType === 'comic' ? 'Comma-separated (e.g. Scott Snyder)' : 'Optional'}
                />
              </div>
              <div className="field">
                <label>Year</label>
                <input
                  className="input"
                  type="number"
                  value={manualYear}
                  onChange={(e) => setManualYear(e.target.value)}
                  placeholder="e.g. 2024"
                />
              </div>
              {mediaType === 'comic' && (
                <>
                  <div className="field">
                    <label>Publisher</label>
                    <input
                      className="input"
                      value={manualPublisher}
                      onChange={(e) => setManualPublisher(e.target.value)}
                      placeholder="e.g. DC Comics, Image Comics"
                    />
                  </div>
                  <div className="field">
                    <label>Artist(s)</label>
                    <input
                      className="input"
                      value={manualArtists}
                      onChange={(e) => setManualArtists(e.target.value)}
                      placeholder="Comma-separated (optional)"
                    />
                  </div>
                  <div className="field">
                    <label>Volume</label>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      value={manualVolume}
                      onChange={(e) => setManualVolume(e.target.value)}
                      placeholder="e.g. 2"
                    />
                  </div>
                  <div className="field">
                    <label>Total Issues</label>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      value={manualTotalIssues}
                      onChange={(e) => setManualTotalIssues(e.target.value)}
                      placeholder="Optional"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* Separate Physical & Digital Holdings */}
          <div className="form-grid">
            <div
              className="panel"
              style={{
                padding: 14,
                background: 'var(--bg-subtle)',
                borderColor: hasPhysical ? 'var(--physical)' : 'var(--border)',
                gap: 10,
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  fontWeight: 650,
                  fontSize: 13,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={hasPhysical}
                    onChange={(e) => setHasPhysical(e.target.checked)}
                  />
                  Physical Platform / Format
                </span>
                <span className="badge badge-physical">Physical</span>
              </label>
              <div className="field">
                <label>Format / Console</label>
                {gamePhysicalOptions.length > 0 ? (
                  <GamePlatformSelect
                    key={selectedCandidate?.externalId ?? 'default'}
                    options={gamePhysicalOptions}
                    value={physicalFormat}
                    onChange={setPhysicalFormat}
                    disabled={!hasPhysical}
                    ariaLabel="Format / Console"
                    placeholder="e.g. Switch, PS5, Custom edition"
                  />
                ) : (
                  <>
                    <input
                      className="input"
                      list="add-physical-options"
                      disabled={!hasPhysical}
                      value={physicalFormat}
                      onChange={(e) => setPhysicalFormat(e.target.value)}
                      placeholder="e.g. 4K Blu-ray, Switch, Hardcover"
                      style={{ opacity: hasPhysical ? 1 : 0.5 }}
                    />
                    <datalist id="add-physical-options">
                      {PLATFORM_SUGGESTIONS[mediaType].physical.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </>
                )}
              </div>
              <div className="field">
                <label>Shelf</label>
                <ShelfSelect
                  value={physicalShelf}
                  onChange={setPhysicalShelf}
                  options={shelves}
                  onUpdateOptions={onUpdateShelves}
                  disabled={!hasPhysical}
                />
              </div>
              <div className="field">
                <label>Notes (optional)</label>
                <input
                  className="input"
                  disabled={!hasPhysical}
                  value={physicalNotes}
                  onChange={(e) => setPhysicalNotes(e.target.value)}
                  placeholder="Edition, condition, etc."
                  style={{ opacity: hasPhysical ? 1 : 0.5 }}
                />
              </div>
              {mediaType === 'comic' && (
                <div className="field">
                  <label>Issues Covered (optional)</label>
                  <input
                    className="input"
                    disabled={!hasPhysical}
                    value={physicalIssuesText}
                    onChange={(e) => setPhysicalIssuesText(e.target.value)}
                    placeholder="e.g. 1-12, 14, 18-20 (blank for one-shot)"
                    style={{ opacity: hasPhysical ? 1 : 0.5 }}
                  />
                </div>
              )}
            </div>

            <div
              className="panel"
              style={{
                padding: 14,
                background: 'var(--bg-subtle)',
                borderColor: hasDigital ? 'var(--digital)' : 'var(--border)',
                gap: 10,
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  fontWeight: 650,
                  fontSize: 13,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={hasDigital}
                    onChange={(e) => setHasDigital(e.target.checked)}
                  />
                  Digital Platform / Storefront
                </span>
                <span className="badge badge-digital">Digital</span>
              </label>
              <div className="field">
                <label>Storefront / Library</label>
                <input
                  className="input"
                  list="add-digital-options"
                  disabled={!hasDigital}
                  value={digitalPlatform}
                  onChange={(e) => setDigitalPlatform(e.target.value)}
                  placeholder="e.g. Steam, Apple TV, Kindle"
                  style={{ opacity: hasDigital ? 1 : 0.5 }}
                />
                <datalist id="add-digital-options">
                  {digitalSuggestions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
              <div className="field">
                <label>Notes (optional)</label>
                <input
                  className="input"
                  disabled={!hasDigital}
                  value={digitalNotes}
                  onChange={(e) => setDigitalNotes(e.target.value)}
                  placeholder="Redeemed code, digital-only, etc."
                  style={{ opacity: hasDigital ? 1 : 0.5 }}
                />
              </div>
              {mediaType === 'comic' && (
                <div className="field">
                  <label>Issues Covered (optional)</label>
                  <input
                    className="input"
                    disabled={!hasDigital}
                    value={digitalIssuesText}
                    onChange={(e) => setDigitalIssuesText(e.target.value)}
                    placeholder="e.g. 1-12, 14, 18-20 (blank for one-shot)"
                    style={{ opacity: hasDigital ? 1 : 0.5 }}
                  />
                </div>
              )}
            </div>
          </div>
          {!hasValidHolding && (
            <div style={{ fontSize: 12, color: 'var(--danger)' }}>
              Select at least one Physical or Digital Holding to add this Title.
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          {tab === 'search' ? (
            <button
              className="btn btn-primary"
              disabled={!selectedCandidate || !hasValidHolding || enriching}
              onClick={() => void handleCreateFromCandidate()}
              style={{ opacity: selectedCandidate && hasValidHolding && !enriching ? 1 : 0.5 }}
            >
              {enriching ? 'Adding…' : 'Add to Collection'}
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={!manualTitle.trim() || !hasValidHolding}
              onClick={handleCreateManual}
              style={{ opacity: manualTitle.trim() && hasValidHolding ? 1 : 0.5 }}
            >
              Add Unmatched Title
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
