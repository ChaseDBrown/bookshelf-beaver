import type { ReactNode } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  LayoutGrid,
  List as ListIcon,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  MEDIA_TYPE_META,
  formatIssueRanges,
  formatSeasonRanges,
  getCombinedOwnedIssues,
  getCombinedOwnedSeasons,
  getOwnershipSummary,
  type List,
  type MediaType,
  type Title,
} from '../domain/types';
import {
  getTitlePrimaryCreator,
  type MatchFilter,
  type OwnershipFilter,
  type SortField,
  type SortPreference,
} from '../domain/collectionQueries';
import { MediaTypeIcon, PosterArt } from './MediaHelpers';
import { MetadataSourceBadge } from './MetadataSourceBadge';

export type ViewMode = 'grid' | 'list';

const SORT_OPTIONS: { value: SortField; label: string }[] = [
  { value: 'default', label: 'Default / Added' },
  { value: 'title', label: 'Title' },
  { value: 'year', label: 'Year' },
  { value: 'creator', label: 'Creator' },
  { value: 'type', label: 'Type' },
  { value: 'match', label: 'Match Status' },
];

export function CollectionView({
  heading,
  subtitle,
  titles,
  allPlatforms,
  lists,
  ownershipFilter,
  onOwnershipFilterChange,
  platformFilter,
  onPlatformFilterChange,
  matchFilter,
  onMatchFilterChange,
  sort,
  onSortChange,
  viewMode,
  onViewModeChange,
  onClearFilters,
  hasActiveFilters,
  onSelectTitle,
  onOpenAdd,
  onOpenImport,
  activeMediaType,
}: {
  heading: string;
  subtitle: ReactNode;
  titles: Title[];
  allPlatforms: string[];
  lists: List[];
  ownershipFilter: OwnershipFilter;
  onOwnershipFilterChange: (v: OwnershipFilter) => void;
  platformFilter: string;
  onPlatformFilterChange: (v: string) => void;
  matchFilter: MatchFilter;
  onMatchFilterChange: (v: MatchFilter) => void;
  sort: SortPreference;
  onSortChange: (v: SortPreference) => void;
  viewMode: ViewMode;
  onViewModeChange: (v: ViewMode) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
  onSelectTitle: (title: Title) => void;
  onOpenAdd: () => void;
  onOpenImport: () => void;
  activeMediaType?: MediaType;
}) {
  const handleToggleSortDirection = () => {
    onSortChange({
      ...sort,
      direction: sort.direction === 'asc' ? 'desc' : 'asc',
    });
  };

  const handleHeaderSort = (field: SortField) => {
    if (sort.field === field) {
      handleToggleSortDirection();
    } else {
      onSortChange({ field, direction: 'asc' });
    }
  };

  const renderSortHeader = (field: SortField, label: string) => {
    const active = sort.field === field;
    const ariaSort = active
      ? sort.direction === 'asc'
        ? 'ascending'
        : 'descending'
      : 'none';
    const Icon = !active ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th aria-sort={ariaSort}>
        <button
          type="button"
          className={`sort-header-btn ${active ? 'active' : ''}`}
          onClick={() => handleHeaderSort(field)}
        >
          <span>{label}</span>
          <Icon size={12} className="sort-header-icon" aria-hidden="true" />
        </button>
      </th>
    );
  };
  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{heading}</h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={onOpenImport}>
            <Upload size={15} />
            Import
          </button>
          <button className="btn btn-primary" onClick={onOpenAdd}>
            <Plus size={15} />
            Add {activeMediaType ? MEDIA_TYPE_META[activeMediaType].singular : 'Title'}
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <div className="filter-group">
          <div className="segmented" role="group" aria-label="Ownership filter">
            {(
              [
                ['all', 'All'],
                ['physical', 'Physical Only'],
                ['digital', 'Digital Only'],
                ['both', 'Both'],
              ] as [OwnershipFilter, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                className={ownershipFilter === value ? 'active' : ''}
                onClick={() => onOwnershipFilterChange(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            className="select-pill"
            value={platformFilter}
            onChange={(e) => onPlatformFilterChange(e.target.value)}
            aria-label="Platform or format filter"
          >
            <option value="all">All Platforms & Formats</option>
            {allPlatforms.map((platform) => (
              <option key={platform} value={platform}>
                {platform}
              </option>
            ))}
          </select>

          <select
            className="select-pill"
            value={matchFilter}
            onChange={(e) => onMatchFilterChange(e.target.value as MatchFilter)}
            aria-label="Match status filter"
          >
            <option value="all">All Match Statuses</option>
            <option value="matched">Matched</option>
            <option value="needs_attention">Needs Attention</option>
            <option value="needs_review">Needs Review</option>
            <option value="unmatched">Unmatched</option>
          </select>

          {hasActiveFilters && (
            <button className="btn btn-ghost btn-sm" onClick={onClearFilters}>
              <RotateCcw size={13} />
              Clear filters
            </button>
          )}
        </div>

        <div className="filter-group">
          <div className="sort-control">
            <select
              className="select-pill"
              value={sort.field}
              onChange={(e) =>
                onSortChange({ ...sort, field: e.target.value as SortField })
              }
              aria-label="Sort by"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  Sort: {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="sort-dir-btn"
              onClick={handleToggleSortDirection}
              aria-label={`Sort direction: ${sort.direction === 'asc' ? 'ascending' : 'descending'}. Click to switch to ${sort.direction === 'asc' ? 'descending' : 'ascending'}.`}
              title={sort.direction === 'asc' ? 'Ascending (click for descending)' : 'Descending (click for ascending)'}
            >
              {sort.direction === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
            </button>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>
            {titles.length} {titles.length === 1 ? 'Title' : 'Titles'}
          </span>
          <div className="segmented" role="group" aria-label="View mode">
            <button
              className={viewMode === 'grid' ? 'active' : ''}
              onClick={() => onViewModeChange('grid')}
              title="Cover Grid"
            >
              <LayoutGrid size={14} />
            </button>
            <button
              className={viewMode === 'list' ? 'active' : ''}
              onClick={() => onViewModeChange('list')}
              title="Compact List"
            >
              <ListIcon size={14} />
            </button>
          </div>
        </div>
      </div>

      {titles.length === 0 ? (
        <div className="empty-state">
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 600, color: 'var(--text)' }}>
            No matching Titles found
          </div>
          <p style={{ margin: 0, maxWidth: 420, fontSize: 13.5 }}>
            Try loosening your search or filters, or add/import new media into your collection.
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            {hasActiveFilters && (
              <button className="btn" onClick={onClearFilters}>
                Clear filters
              </button>
            )}
            <button className="btn btn-primary" onClick={onOpenAdd}>
              <Plus size={15} />
              Add Title
            </button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="media-grid">
          {titles.map((title) => {
            const ownership = getOwnershipSummary(title);
            const seasons = getCombinedOwnedSeasons(title);
            const tvMeta = title.metadata.mediaType === 'tv' ? title.metadata : undefined;
            const issues = getCombinedOwnedIssues(title);
            const comicMeta = title.metadata.mediaType === 'comic' ? title.metadata : undefined;
            return (
              <button
                key={title.id}
                className="media-card"
                onClick={() => onSelectTitle(title)}
              >
                <PosterArt
                  gradient={title.coverGradient}
                  accent={title.coverAccent}
                  monogram={title.coverMonogram}
                  mediaType={title.mediaType}
                  caption={getTitlePrimaryCreator(title)}
                  matchStatus={title.match.status}
                  imageUrl={title.coverImageUrl}
                  alt={title.title}
                />
                <div className="card-meta">
                  <div className="card-title">{title.title}</div>
                  <div className="card-sub">
                    {title.year ?? '—'} · {getTitlePrimaryCreator(title)}
                  </div>
                  <div className="card-badges">
                    {title.mediaType === 'game' ? (
                      title.holdings.slice(0, 3).map((h) => (
                        <span
                          key={h.id}
                          className={`badge ${h.kind === 'physical' ? 'badge-physical' : 'badge-digital'}`}
                        >
                          {h.platformOrFormat}
                        </span>
                      ))
                    ) : (
                      <>
                        {(ownership === 'physical' || ownership === 'both') && (
                          <span className="badge badge-physical">Physical</span>
                        )}
                        {(ownership === 'digital' || ownership === 'both') && (
                          <span className="badge badge-digital">Digital</span>
                        )}
                      </>
                    )}
                    {tvMeta && (
                      <span className="badge badge-neutral">
                        {formatSeasonRanges(seasons)} / {tvMeta.totalSeasons}
                      </span>
                    )}
                    {comicMeta && issues.length > 0 && (
                      <span className="badge badge-neutral">
                        {formatIssueRanges(issues)}
                        {comicMeta.totalIssues ? ` / ${comicMeta.totalIssues}` : ''}
                      </span>
                    )}
                    {title.match.status !== 'matched' && (
                      <span
                        className={`badge ${
                          title.match.status === 'unmatched' ? 'badge-danger' : 'badge-warn'
                        }`}
                      >
                        {title.match.status === 'unmatched' ? 'Unmatched' : 'Review'}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {renderSortHeader('title', 'Title')}
                {renderSortHeader('type', 'Type')}
                {renderSortHeader('creator', 'Creator')}
                {renderSortHeader('year', 'Year')}
                <th>Holdings & Platforms</th>
                {renderSortHeader('match', 'Match')}
                <th>Lists</th>
              </tr>
            </thead>
            <tbody>
              {titles.map((title) => {
                const tvMeta = title.metadata.mediaType === 'tv' ? title.metadata : undefined;
                const seasons = getCombinedOwnedSeasons(title);
                const comicMeta = title.metadata.mediaType === 'comic' ? title.metadata : undefined;
                const issues = getCombinedOwnedIssues(title);
                const titleLists = lists.filter((l) => title.listIds.includes(l.id));
                return (
                  <tr key={title.id} onClick={() => onSelectTitle(title)}>
                    <td>
                      <div className="table-title-cell">
                        <PosterArt
                          gradient={title.coverGradient}
                          accent={title.coverAccent}
                          monogram={title.coverMonogram}
                          mediaType={title.mediaType}
                          imageUrl={title.coverImageUrl}
                          alt={title.title}
                          size="mini"
                        />
                        <div style={{ fontWeight: 600 }}>{title.title}</div>
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-neutral">
                        <MediaTypeIcon mediaType={title.mediaType} size={12} />
                        {MEDIA_TYPE_META[title.mediaType].singular}
                      </span>
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      {getTitlePrimaryCreator(title)}
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                      {title.year ?? '—'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {title.holdings.map((h) => (
                          <span
                            key={h.id}
                            className={`badge ${h.kind === 'physical' ? 'badge-physical' : 'badge-digital'}`}
                          >
                            {h.platformOrFormat}
                            {h.ownedSeasons && h.ownedSeasons.length > 0
                              ? ` (${formatSeasonRanges(h.ownedSeasons)})`
                              : ''}
                            {h.ownedIssues && h.ownedIssues.length > 0
                              ? ` (${formatIssueRanges(h.ownedIssues)})`
                              : ''}
                          </span>
                        ))}
                        {tvMeta && (
                          <span className="badge badge-neutral">
                            Total: {seasons.length}/{tvMeta.totalSeasons}
                          </span>
                        )}
                        {comicMeta && issues.length > 0 && (
                          <span className="badge badge-neutral">
                            {comicMeta.totalIssues
                              ? `${issues.length}/${comicMeta.totalIssues} issues`
                              : `${issues.length} issues`}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {title.match.status === 'matched' ? (
                        <span className="badge badge-physical">
                          <CheckCircle2 size={11} />
                          <MetadataSourceBadge source={title.match.source} />
                        </span>
                      ) : (
                        <span
                          className={`badge ${
                            title.match.status === 'unmatched' ? 'badge-danger' : 'badge-warn'
                          }`}
                        >
                          <AlertCircle size={11} />
                          {title.match.status === 'unmatched' ? 'Unmatched' : 'Needs Review'}
                        </span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {titleLists.slice(0, 2).map((l) => (
                          <span key={l.id} className="badge badge-neutral">
                            <span className="shelf-dot" style={{ background: l.color, width: 7, height: 7 }} />
                            {l.name}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
