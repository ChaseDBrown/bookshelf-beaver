import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Disc3,
  Film,
  Gamepad2,
  Home,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import {
  MEDIA_TYPE_META,
  getOwnershipSummary,
  type MediaType,
  type Shelf,
  type ThemeId,
  type Title,
} from './domain/types';
import { CollectionService } from './services/CollectionService';
import { AddTitleModal } from './components/AddTitleModal';
import {
  CollectionView,
  type MatchFilter,
  type OwnershipFilter,
  type ViewMode,
} from './components/CollectionView';
import { DashboardView } from './components/DashboardView';
import { ImportWizardModal } from './components/ImportWizardModal';
import { TitleDetailModal } from './components/TitleDetailModal';
import { getTitlePrimaryCreator } from './components/MediaHelpers';

type ActiveNav =
  | { kind: 'home' }
  | { kind: 'all' }
  | { kind: 'media'; mediaType: MediaType }
  | { kind: 'list'; shelfId: string }
  | { kind: 'shelf'; shelfName: string };

const THEMES: { id: ThemeId; label: string; swatch: string }[] = [
  { id: 'warm-bookshelf', label: 'Warm Bookshelf', swatch: '#f6f0e4' },
  { id: 'cinema-dark', label: 'Cinema Dark', swatch: '#0e1116' },
  { id: 'clean-catalog', label: 'Clean Catalog', swatch: '#ffffff' },
];

const MEDIA_NAV: { type: MediaType; icon: typeof Film }[] = [
  { type: 'movie', icon: Film },
  { type: 'tv', icon: Tv },
  { type: 'book', icon: BookOpen },
  { type: 'game', icon: Gamepad2 },
  { type: 'music', icon: Disc3 },
];

const SHELF_COLORS = ['#e59a38', '#4ea88a', '#6b9be8', '#c97b84', '#9c7fe0', '#d9724e'];

export function App() {
  const [titles, setTitles] = useState<Title[]>([]);
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [shelfLocations, setShelfLocations] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = window.localStorage.getItem('bookshelf-beaver:theme') as ThemeId | null;
    return saved && THEMES.some((t) => t.id === saved) ? saved : 'warm-bookshelf';
  });

  const [nav, setNav] = useState<ActiveNav>({ kind: 'home' });
  const [searchQuery, setSearchQuery] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  const [selectedTitleId, setSelectedTitleId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [addingShelf, setAddingShelf] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');
  const [addingPhysicalShelf, setAddingPhysicalShelf] = useState(false);
  const [newPhysicalShelfName, setNewPhysicalShelfName] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    CollectionService.loadAll().then((state) => {
      setTitles(state.titles);
      setShelves(state.shelves);
      setShelfLocations(state.shelfLocations);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem('bookshelf-beaver:theme', theme);
  }, [theme]);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const persistTitles = (next: Title[]) => {
    setTitles(next);
    void CollectionService.saveTitles(next);
  };

  const persistShelves = (next: Shelf[]) => {
    setShelves(next);
    void CollectionService.saveShelves(next);
  };

  const persistShelfLocations = (next: string[]) => {
    setShelfLocations(next);
    void CollectionService.saveShelfLocations(next);
  };

  const handleUpdateTitle = (updated: Title) => {
    persistTitles(titles.map((t) => (t.id === updated.id ? updated : t)));
  };

  const handleDeleteTitle = (id: string) => {
    const target = titles.find((t) => t.id === id);
    persistTitles(titles.filter((t) => t.id !== id));
    if (target) notify(`Deleted "${target.title}"`);
  };

  const handleCreateTitle = (newTitle: Title) => {
    persistTitles([newTitle, ...titles]);
    notify(`Added "${newTitle.title}"`);
  };

  const handleCreateShelf = () => {
    if (!newShelfName.trim()) return;
    const color = SHELF_COLORS[shelves.length % SHELF_COLORS.length];
    const shelf = CollectionService.createShelf(newShelfName, color);
    persistShelves([...shelves, shelf]);
    setNewShelfName('');
    setAddingShelf(false);
    setNav({ kind: 'list', shelfId: shelf.id });
    notify(`Created List "${shelf.name}"`);
  };

  const handleCreatePhysicalShelf = () => {
    const trimmed = newPhysicalShelfName.trim();
    if (!trimmed) return;
    if (!shelfLocations.includes(trimmed)) {
      persistShelfLocations([...shelfLocations, trimmed]);
    }
    setNewPhysicalShelfName('');
    setAddingPhysicalShelf(false);
    setNav({ kind: 'shelf', shelfName: trimmed });
    notify(`Created Shelf "${trimmed}"`);
  };

  const handleResetDemo = async () => {
    const state = await CollectionService.resetToSeed();
    setTitles(state.titles);
    setShelves(state.shelves);
    setShelfLocations(state.shelfLocations);
    notify('Reset sample collection');
  };

  const scopedTitles = useMemo(() => {
    if (nav.kind === 'media') {
      return titles.filter((t) => t.mediaType === nav.mediaType);
    }
    if (nav.kind === 'list') {
      return titles.filter((t) => t.shelfIds.includes(nav.shelfId));
    }
    if (nav.kind === 'shelf') {
      return titles.filter((t) =>
        t.holdings.some((h) => h.kind === 'physical' && h.shelfLocation === nav.shelfName),
      );
    }
    return titles;
  }, [titles, nav]);

  const allPlatforms = useMemo(() => {
    const set = new Set<string>();
    for (const t of scopedTitles) {
      for (const h of t.holdings) set.add(h.platformOrFormat);
      if (t.metadata.mediaType === 'game') {
        for (const p of t.metadata.platforms) set.add(p);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scopedTitles]);

  const filteredTitles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedTitles.filter((t) => {
      if (ownershipFilter !== 'all' && getOwnershipSummary(t) !== ownershipFilter) {
        return false;
      }
      if (platformFilter !== 'all') {
        const holdingHit = t.holdings.some((h) => h.platformOrFormat === platformFilter);
        const gamePlatformHit =
          t.metadata.mediaType === 'game' && t.metadata.platforms.includes(platformFilter);
        if (!holdingHit && !gamePlatformHit) return false;
      }
      if (matchFilter === 'needs_attention' && t.match.status === 'matched') {
        return false;
      }
      if (
        matchFilter !== 'all' &&
        matchFilter !== 'needs_attention' &&
        t.match.status !== matchFilter
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          t.title,
          getTitlePrimaryCreator(t),
          t.year ? String(t.year) : '',
          ...t.holdings.map((h) => h.platformOrFormat),
          ...t.metadata.genres,
          ...(t.metadata.mediaType === 'game' ? t.metadata.platforms : []),
          ...(t.metadata.mediaType === 'movie' || t.metadata.mediaType === 'tv'
            ? t.metadata.cast
            : []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [scopedTitles, ownershipFilter, platformFilter, matchFilter, searchQuery]);

  const hasActiveFilters =
    ownershipFilter !== 'all' ||
    platformFilter !== 'all' ||
    matchFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const clearFilters = () => {
    setOwnershipFilter('all');
    setPlatformFilter('all');
    setMatchFilter('all');
    setSearchQuery('');
  };

  const selectedTitle = titles.find((t) => t.id === selectedTitleId) ?? null;

  const collectionHeading =
    nav.kind === 'media'
      ? MEDIA_TYPE_META[nav.mediaType].label
      : nav.kind === 'list'
        ? shelves.find((s) => s.id === nav.shelfId)?.name ?? 'List'
        : nav.kind === 'shelf'
          ? nav.shelfName
          : 'All Media';

  const collectionSubtitle =
    nav.kind === 'media'
      ? `Matched via ${MEDIA_TYPE_META[nav.mediaType].source}. Track physical copies and digital platforms side by side.`
      : nav.kind === 'list'
        ? shelves.find((s) => s.id === nav.shelfId)?.description ??
          'Custom cross-media List.'
        : nav.kind === 'shelf'
          ? `Physical Holdings located on "${nav.shelfName}".`
          : 'Every Movie, TV Show, Book, Video Game, and Album in your collection.';

  if (!loaded) {
    return null;
  }

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <BookOpen size={18} />
          </div>
          <div>
            <div className="brand-name">Bookshelf Beaver</div>
            <div className="brand-sub">Media Collection Catalog</div>
          </div>
        </div>

        <nav className="nav-section" aria-label="Primary navigation">
          <button
            className={`nav-item ${nav.kind === 'home' ? 'active' : ''}`}
            onClick={() => setNav({ kind: 'home' })}
          >
            <span className="nav-item-left">
              <Home size={16} />
              <span className="nav-item-label">Dashboard</span>
            </span>
          </button>
          <button
            className={`nav-item ${nav.kind === 'all' ? 'active' : ''}`}
            onClick={() => {
              setNav({ kind: 'all' });
              setPlatformFilter('all');
            }}
          >
            <span className="nav-item-left">
              <Layers size={16} />
              <span className="nav-item-label">All Media</span>
            </span>
            <span className="nav-count">{titles.length}</span>
          </button>
        </nav>

        <div className="nav-section">
          <div className="nav-section-header">
            <span>Libraries</span>
          </div>
          {MEDIA_NAV.map(({ type, icon: Icon }) => {
            const count = titles.filter((t) => t.mediaType === type).length;
            const active = nav.kind === 'media' && nav.mediaType === type;
            return (
              <button
                key={type}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => {
                  setNav({ kind: 'media', mediaType: type });
                  setPlatformFilter('all');
                }}
              >
                <span className="nav-item-left">
                  <Icon size={16} />
                  <span className="nav-item-label">{MEDIA_TYPE_META[type].label}</span>
                </span>
                <span className="nav-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="nav-section">
          <div className="nav-section-header">
            <span>Shelves</span>
            <button
              className="icon-btn"
              style={{ width: 22, height: 22 }}
              onClick={() => setAddingPhysicalShelf((v) => !v)}
              title="New Shelf"
            >
              <Plus size={14} />
            </button>
          </div>

          {addingPhysicalShelf && (
            <div style={{ display: 'flex', gap: 4, padding: '0 4px 6px' }}>
              <input
                className="input"
                style={{ padding: '5px 8px', fontSize: 12.5 }}
                value={newPhysicalShelfName}
                onChange={(e) => setNewPhysicalShelfName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreatePhysicalShelf()}
                placeholder="Shelf name..."
                autoFocus
              />
              <button className="btn btn-primary btn-sm" onClick={handleCreatePhysicalShelf}>
                Add
              </button>
            </div>
          )}

          {shelfLocations.map((location) => {
            const count = titles.filter((t) =>
              t.holdings.some((h) => h.kind === 'physical' && h.shelfLocation === location),
            ).length;
            const active = nav.kind === 'shelf' && nav.shelfName === location;
            return (
              <button
                key={location}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => {
                  setNav({ kind: 'shelf', shelfName: location });
                  setPlatformFilter('all');
                }}
              >
                <span className="nav-item-left">
                  <BookOpen size={14} style={{ opacity: 0.7 }} />
                  <span className="nav-item-label">{location}</span>
                </span>
                <span className="nav-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="nav-section">
          <div className="nav-section-header">
            <span>Lists</span>
            <button
              className="icon-btn"
              style={{ width: 22, height: 22 }}
              onClick={() => setAddingShelf((v) => !v)}
              title="New List"
            >
              <Plus size={14} />
            </button>
          </div>

          {addingShelf && (
            <div style={{ display: 'flex', gap: 4, padding: '0 4px 6px' }}>
              <input
                className="input"
                style={{ padding: '5px 8px', fontSize: 12.5 }}
                value={newShelfName}
                onChange={(e) => setNewShelfName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateShelf()}
                placeholder="List name..."
                autoFocus
              />
              <button className="btn btn-primary btn-sm" onClick={handleCreateShelf}>
                Add
              </button>
            </div>
          )}

          {shelves.map((shelf) => {
            const count = titles.filter((t) => t.shelfIds.includes(shelf.id)).length;
            const active = nav.kind === 'list' && nav.shelfId === shelf.id;
            return (
              <button
                key={shelf.id}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => {
                  setNav({ kind: 'list', shelfId: shelf.id });
                  setPlatformFilter('all');
                }}
              >
                <span className="nav-item-left">
                  <span className="shelf-dot" style={{ background: shelf.color }} />
                  <span className="nav-item-label">{shelf.name}</span>
                </span>
                <span className="nav-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="sidebar-footer">
          <button className="nav-item" onClick={() => setShowImportModal(true)}>
            <span className="nav-item-left">
              <Upload size={15} />
              <span className="nav-item-label">Import Wizard</span>
            </span>
          </button>
          <button className="nav-item" onClick={handleResetDemo}>
            <span className="nav-item-left">
              <RefreshCw size={15} />
              <span className="nav-item-label">Reset Sample Data</span>
            </span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-column">
        <header className="topbar">
          <div className="search-wrap">
            <Search size={15} />
            <input
              className="search-input"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (nav.kind === 'home' && e.target.value.trim()) {
                  setNav({ kind: 'all' });
                }
              }}
              placeholder="Search titles, directors, authors, platforms (e.g. Switch, Steam)..."
            />
            {searchQuery && (
              <button
                className="search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="topbar-actions">
            <div className="theme-switcher" role="group" aria-label="Aesthetic theme">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  className={`theme-pill ${theme === t.id ? 'active' : ''}`}
                  onClick={() => setTheme(t.id)}
                  title={`Switch to ${t.label} aesthetic`}
                >
                  <span className="theme-swatch" style={{ background: t.swatch }} />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            <button className="btn btn-sm" onClick={() => setShowImportModal(true)}>
              <Upload size={14} />
              Import
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => setShowAddModal(true)}>
              <Plus size={14} />
              Add Title
            </button>
          </div>
        </header>

        <main className="content">
          {nav.kind === 'home' ? (
            <DashboardView
              titles={titles}
              onNavigate={(target) => {
                if (target === 'all') setNav({ kind: 'all' });
                else setNav({ kind: 'media', mediaType: target });
                clearFilters();
              }}
              onSelectTitle={(t) => setSelectedTitleId(t.id)}
              onOpenImport={() => setShowImportModal(true)}
              onOpenAdd={() => setShowAddModal(true)}
              onFilterNeedsAttention={() => {
                setNav({ kind: 'all' });
                setOwnershipFilter('all');
                setPlatformFilter('all');
                setMatchFilter('needs_attention');
              }}
            />
          ) : (
            <CollectionView
              heading={collectionHeading}
              subtitle={collectionSubtitle}
              titles={filteredTitles}
              allPlatforms={allPlatforms}
              shelves={shelves}
              ownershipFilter={ownershipFilter}
              onOwnershipFilterChange={setOwnershipFilter}
              platformFilter={platformFilter}
              onPlatformFilterChange={setPlatformFilter}
              matchFilter={matchFilter}
              onMatchFilterChange={setMatchFilter}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              onClearFilters={clearFilters}
              hasActiveFilters={hasActiveFilters}
              onSelectTitle={(t) => setSelectedTitleId(t.id)}
              onOpenAdd={() => setShowAddModal(true)}
              onOpenImport={() => setShowImportModal(true)}
              activeMediaType={nav.kind === 'media' ? nav.mediaType : undefined}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {selectedTitle && (
        <TitleDetailModal
          title={selectedTitle}
          shelves={shelves}
          shelfLocations={shelfLocations}
          onUpdateShelfLocations={persistShelfLocations}
          onClose={() => setSelectedTitleId(null)}
          onUpdate={handleUpdateTitle}
          onDelete={handleDeleteTitle}
          onNotify={notify}
        />
      )}

      {showAddModal && (
        <AddTitleModal
          defaultMediaType={nav.kind === 'media' ? nav.mediaType : 'movie'}
          shelfLocations={shelfLocations}
          onUpdateShelfLocations={persistShelfLocations}
          onClose={() => setShowAddModal(false)}
          onCreate={handleCreateTitle}
        />
      )}

      {showImportModal && (
        <ImportWizardModal
          existingTitles={titles}
          onClose={() => setShowImportModal(false)}
          onCommit={(nextTitles, summary) => {
            persistTitles(nextTitles);
            notify(summary);
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={15} style={{ color: 'var(--physical)' }} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
export default App;
