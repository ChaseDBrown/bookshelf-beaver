import {
  AlertCircle,
  ArrowRight,
  HardDrive,
  Layers,
  Package,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  MEDIA_TYPE_META,
  getOwnershipSummary,
  type MediaType,
  type Title,
} from '../domain/types';
import { getTitlePrimaryCreator } from '../domain/collectionQueries';
import { MediaTypeIcon, PosterArt } from './MediaHelpers';
import { MetadataSourceBadge } from './MetadataSourceBadge';

const MEDIA_ORDER: MediaType[] = ['movie', 'tv', 'book', 'comic', 'game', 'music'];

export function DashboardView({
  titles,
  onNavigate,
  onSelectTitle,
  onOpenImport,
  onOpenAdd,
  onFilterNeedsAttention,
}: {
  titles: Title[];
  onNavigate: (view: 'all' | MediaType) => void;
  onSelectTitle: (title: Title) => void;
  onOpenImport: () => void;
  onOpenAdd: () => void;
  onFilterNeedsAttention: () => void;
}) {
  const totalHoldings = titles.reduce((sum, t) => sum + t.holdings.length, 0);
  const physicalOnly = titles.filter((t) => getOwnershipSummary(t) === 'physical').length;
  const digitalOnly = titles.filter((t) => getOwnershipSummary(t) === 'digital').length;
  const bothOwned = titles.filter((t) => getOwnershipSummary(t) === 'both').length;
  const needsAttention = titles.filter((t) => t.match.status !== 'matched');

  const countsByType = MEDIA_ORDER.map((type) => ({
    type,
    count: titles.filter((t) => t.mediaType === type).length,
  }));
  const maxCount = Math.max(1, ...countsByType.map((c) => c.count));

  const recentTitles = [...titles]
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    .slice(0, 6);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Your Collection</h1>
          <p className="page-subtitle">
            Unified catalog across physical shelves and digital storefronts.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={onOpenImport}>
            <Upload size={15} />
            Import
          </button>
          <button className="btn btn-primary" onClick={onOpenAdd}>
            <Sparkles size={15} />
            Add Title
          </button>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">
            <span>Total Titles</span>
            <Layers size={15} />
          </div>
          <div className="stat-value">{titles.length}</div>
          <div className="stat-foot">{totalHoldings} total Holdings tracked</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">
            <span>Physical Copies</span>
            <Package size={15} style={{ color: 'var(--physical)' }} />
          </div>
          <div className="stat-value">{physicalOnly + bothOwned}</div>
          <div className="stat-foot">
            {physicalOnly} physical-only · {bothOwned} also digital
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">
            <span>Digital-Only</span>
            <HardDrive size={15} style={{ color: 'var(--digital)' }} />
          </div>
          <div className="stat-value">{digitalOnly}</div>
          <div className="stat-foot">
            {digitalOnly + bothOwned} Titles with digital access
          </div>
        </div>

        <button
          className="stat-card"
          style={{ textAlign: 'left', cursor: 'pointer' }}
          onClick={onFilterNeedsAttention}
        >
          <div className="stat-label">
            <span>Match Queue</span>
            <AlertCircle
              size={15}
              style={{ color: needsAttention.length > 0 ? 'var(--warn)' : 'var(--physical)' }}
            />
          </div>
          <div className="stat-value">{needsAttention.length}</div>
          <div className="stat-foot">
            {needsAttention.length > 0
              ? 'Needs review or unmatched'
              : 'All Titles cleanly matched'}
          </div>
        </button>
      </div>

      <div className="dashboard-split">
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Library Breakdown</h2>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('all')}>
              Browse all <ArrowRight size={13} />
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {countsByType.map(({ type, count }) => (
              <button
                key={type}
                className="bar-row"
                style={{
                  border: 0,
                  background: 'transparent',
                  padding: '4px 0',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
                onClick={() => onNavigate(type)}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                  <MediaTypeIcon mediaType={type} size={15} />
                  {MEDIA_TYPE_META[type].label}
                </span>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{ width: `${(count / maxCount) * 100}%` }}
                  />
                </div>
                <span style={{ textAlign: 'right', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div
            style={{
              marginTop: 6,
              paddingTop: 12,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 12.5,
              color: 'var(--text-secondary)',
            }}
          >
            <span className="badge badge-physical">Physical only: {physicalOnly}</span>
            <span className="badge badge-digital">Digital only: {digitalOnly}</span>
            <span className="badge badge-accent">Both Physical & Digital: {bothOwned}</span>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Needs Matching Attention</h2>
            {needsAttention.length > 0 && (
              <button className="btn btn-ghost btn-sm" onClick={onFilterNeedsAttention}>
                View queue <ArrowRight size={13} />
              </button>
            )}
          </div>
          {needsAttention.length === 0 ? (
            <div style={{ padding: '18px 0', color: 'var(--text-muted)', fontSize: 13 }}>
              Every Title in your collection is matched to a Metadata Source.
            </div>
          ) : (
            <div className="queue-list">
              {needsAttention.slice(0, 4).map((title) => (
                <button
                  key={title.id}
                  className="queue-item"
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => onSelectTitle(title)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                    <PosterArt
                      gradient={title.coverGradient}
                      accent={title.coverAccent}
                      monogram={title.coverMonogram}
                      mediaType={title.mediaType}
                      imageUrl={title.coverImageUrl}
                      alt={title.title}
                      size="mini"
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 13,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {title.title}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {MEDIA_TYPE_META[title.mediaType].singular} ·{' '}
                        <MetadataSourceBadge source={MEDIA_TYPE_META[title.mediaType].source} />
                      </div>
                    </div>
                  </div>
                  <span
                    className={`badge ${
                      title.match.status === 'unmatched' ? 'badge-danger' : 'badge-warn'
                    }`}
                  >
                    {title.match.status === 'unmatched' ? 'Unmatched' : 'Review'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Recently Added</h2>
          <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('all')}>
            See all <ArrowRight size={13} />
          </button>
        </div>
        <div className="media-grid">
          {recentTitles.map((title) => {
            const ownership = getOwnershipSummary(title);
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
                    {(ownership === 'physical' || ownership === 'both') && (
                      <span className="badge badge-physical">Physical</span>
                    )}
                    {(ownership === 'digital' || ownership === 'both') && (
                      <span className="badge badge-digital">Digital</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
