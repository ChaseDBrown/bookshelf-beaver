import { useState } from 'react';
import { AlertCircle, Plus, Search, Sparkles, X } from 'lucide-react';
import {
  MEDIA_TYPE_META,
  PLATFORM_SUGGESTIONS,
  type MediaType,
  type MetadataCandidate,
  type Title,
} from '../domain/types';
import { CollectionService, generateId } from '../services/CollectionService';
import { MetadataSourceService } from '../services/MetadataSourceService';
import { PosterArt } from './MediaHelpers';
import { ShelfLocationSelect } from './ShelfLocationSelect';
import { useModalDialog } from '../hooks/useModalDialog';

const MEDIA_TYPES: MediaType[] = ['movie', 'tv', 'book', 'game', 'music'];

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
  onCreate: (title: Title) => void;
}) {
  const { titleId, dialogRef } = useModalDialog(onClose);
  const [tab, setTab] = useState<'search' | 'manual'>('search');
  const [mediaType, setMediaType] = useState<MediaType>(defaultMediaType);

  // Search tab state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<MetadataCandidate[]>([]);
  const [searchNotice, setSearchNotice] = useState<string | undefined>();
  const [selectedCandidate, setSelectedCandidate] = useState<MetadataCandidate | null>(null);

  // Separate Physical & Digital Holding state so both can be entered simultaneously
  const [hasPhysical, setHasPhysical] = useState(true);
  const [physicalFormat, setPhysicalFormat] = useState(
    PLATFORM_SUGGESTIONS[defaultMediaType].physical[0],
  );
  const [physicalShelf, setPhysicalShelf] = useState('');
  const [physicalNotes, setPhysicalNotes] = useState('');

  const [hasDigital, setHasDigital] = useState(false);
  const [digitalPlatform, setDigitalPlatform] = useState(
    PLATFORM_SUGGESTIONS[defaultMediaType].digital[0],
  );
  const [digitalNotes, setDigitalNotes] = useState('');

  // Manual form state
  const [manualTitle, setManualTitle] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualCreator, setManualCreator] = useState('');

  const handleMediaTypeChange = (next: MediaType) => {
    setMediaType(next);
    setPhysicalFormat(PLATFORM_SUGGESTIONS[next].physical[0]);
    setDigitalPlatform(PLATFORM_SUGGESTIONS[next].digital[0]);
    setSelectedCandidate(null);
    setResults([]);
    setSearchNotice(undefined);
  };

  const buildInitialHoldings = (defaultSeasons?: number[]) => {
    const list = [];
    if (hasPhysical && physicalFormat.trim()) {
      list.push(
        CollectionService.createHolding({
          kind: 'physical',
          platformOrFormat: physicalFormat.trim(),
          shelf: physicalShelf.trim() || undefined,
          notes: physicalNotes.trim() || undefined,
          ownedSeasons: defaultSeasons,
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
        }),
      );
    }
    return list;
  };

  const hasValidHolding =
    (hasPhysical && physicalFormat.trim().length > 0) ||
    (hasDigital && digitalPlatform.trim().length > 0);

  const handleSearch = async () => {
    setSearching(true);
    setSearchNotice(undefined);
    const response = await MetadataSourceService.searchWithStatus(query, mediaType);
    setResults(response.candidates);
    setSearchNotice(response.notice);
    setSearching(false);
  };

  const handleCreateFromCandidate = () => {
    if (!selectedCandidate || !hasValidHolding) return;
    const defaultSeasons =
      selectedCandidate.metadata.mediaType === 'tv'
        ? Array.from({ length: selectedCandidate.metadata.totalSeasons }, (_, i) => i + 1)
        : undefined;
    const holdings = buildInitialHoldings(defaultSeasons);
    const newTitle: Title = {
      id: generateId('title'),
      mediaType: selectedCandidate.mediaType,
      title: selectedCandidate.title,
      year: selectedCandidate.year,
      coverGradient: selectedCandidate.coverGradient,
      coverAccent: selectedCandidate.coverAccent,
      coverMonogram: selectedCandidate.coverMonogram,
      match: {
        status: 'matched',
        source: selectedCandidate.source,
        externalId: selectedCandidate.externalId,
        confidence: selectedCandidate.confidence,
        matchedAt: new Date().toISOString(),
      },
      holdings,
      listIds: [],
      metadata: selectedCandidate.metadata,
      addedAt: new Date().toISOString(),
    };
    onCreate(newTitle);
    onClose();
  };

  const handleCreateManual = () => {
    if (!manualTitle.trim() || !hasValidHolding) return;
    const mono =
      manualTitle
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('') || 'NEW';
    const holdings = buildInitialHoldings(mediaType === 'tv' ? [1] : undefined);
    const firstPlatform = holdings[0]?.platformOrFormat ?? 'Unknown';
    const yearNum = Number(manualYear);
    const creator = manualCreator.trim() || 'Unknown';
    const newTitle: Title = {
      id: generateId('title'),
      mediaType,
      title: manualTitle.trim(),
      year: Number.isFinite(yearNum) && yearNum > 1800 ? yearNum : undefined,
      coverGradient: 'linear-gradient(155deg, #4f5d75 0%, #2d3142 62%, #181a24 100%)',
      coverAccent: '#dce4f2',
      coverMonogram: mono,
      match: { status: 'unmatched' },
      holdings,
      listIds: [],
      metadata:
        mediaType === 'movie'
          ? { mediaType: 'movie', director: creator, cast: [], genres: [], synopsis: '' }
          : mediaType === 'tv'
            ? {
                mediaType: 'tv',
                creator,
                cast: [],
                totalSeasons: 3,
                status: 'Unknown',
                genres: [],
                synopsis: '',
              }
            : mediaType === 'book'
              ? {
                  mediaType: 'book',
                  authors: [creator],
                  publisher: 'Unknown',
                  genres: [],
                  synopsis: '',
                }
              : mediaType === 'game'
                ? {
                    mediaType: 'game',
                    developer: creator,
                    publisher: 'Unknown',
                    platforms: [firstPlatform],
                    genres: [],
                    synopsis: '',
                  }
                : {
                    mediaType: 'music',
                    artist: creator,
                    label: 'Unknown',
                    genres: [],
                    tracklist: [],
                  },
      addedAt: new Date().toISOString(),
    };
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
                  Searching {MEDIA_TYPE_META[mediaType].source}...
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
                            onClick={() => setSelectedCandidate(cand)}
                          >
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
                        : mediaType === 'game'
                          ? 'Developer'
                          : 'Artist'}
                </label>
                <input
                  className="input"
                  value={manualCreator}
                  onChange={(e) => setManualCreator(e.target.value)}
                  placeholder="Optional"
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
              </div>
              <div className="field">
                <label>Shelf</label>
                <ShelfLocationSelect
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
                  {PLATFORM_SUGGESTIONS[mediaType].digital.map((opt) => (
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
              disabled={!selectedCandidate || !hasValidHolding}
              onClick={handleCreateFromCandidate}
              style={{ opacity: selectedCandidate && hasValidHolding ? 1 : 0.5 }}
            >
              Add to Collection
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
