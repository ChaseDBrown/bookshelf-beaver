import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Disc3,
  Film,
  Gamepad2,
  HardDrive,
  Home,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import {
  MEDIA_TYPE_META,
  getOwnershipSummary,
  type List,
  type MediaType,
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
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { ImportWizardModal } from './components/ImportWizardModal';
import { SettingsModal } from './components/SettingsModal';
import { TitleDetailModal } from './components/TitleDetailModal';
import { getTitlePrimaryCreator } from './components/MediaHelpers';

type ActiveNav =
  | { kind: 'home' }
  | { kind: 'all' }
  | { kind: 'media'; mediaType: MediaType }
  | { kind: 'list'; listId: string }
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

const LIST_COLORS = ['#e59a38', '#4ea88a', '#6b9be8', '#c97b84', '#9c7fe0', '#d9724e'];

export function App() {
  const [titles, setTitles] = useState<Title[]>([]);
  const [lists, setLists] = useState<List[]>([]);
  const [shelves, setShelves] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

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
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [addingList, setAddingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [addingShelf, setAddingShelf] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    CollectionService.loadAll()
      .then((state) => {
        if (!active) return;
        setTitles(state.titles);
        setLists(state.lists);
        setShelves(state.shelves);
        setLoadError(null);
        setLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to load your collection from browser storage.',
        );
      });
    return () => {
      active = false;
    };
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
    void CollectionService.saveTitles(next).catch((err) => {
      notify(err instanceof Error ? `Save failed: ${err.message}` : 'Failed to save Titles.');
    });
  };

  const persistLists = (next: List[]) => {
    setLists(next);
    void CollectionService.saveLists(next).catch((err) => {
      notify(err instanceof Error ? `Save failed: ${err.message}` : 'Failed to save Lists.');
    });
  };

  const persistShelves = (next: string[]) => {
    setShelves(next);
    void CollectionService.saveShelves(next).catch((err) => {
      notify(err instanceof Error ? `Save failed: ${err.message}` : 'Failed to save Shelves.');
    });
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

  const handleCreateList = () => {
    if (!newListName.trim()) return;
    const color = LIST_COLORS[lists.length % LIST_COLORS.length];
    const list = CollectionService.createList(newListName, color);
    persistLists([...lists, list]);
    setNewListName('');
    setAddingList(false);
    setNav({ kind: 'list', listId: list.id });
    notify(`Created List "${list.name}"`);
  };

  const handleCreateShelf = () => {
    const trimmed = newShelfName.trim();
    if (!trimmed) return;
    if (!shelves.includes(trimmed)) {
      persistShelves([...shelves, trimmed]);
    }
    setNewShelfName('');
    setAddingShelf(false);
    setNav({ kind: 'shelf', shelfName: trimmed });
    notify(`Created Shelf "${trimmed}"`);
  };

  const handleResetDemo = async () => {
    try {
      const state = await CollectionService.resetToSeed();
      setTitles(state.titles);
      setLists(state.lists);
      setShelves(state.shelves);
      notify('Reset sample collection');
    } catch (err) {
      notify(err instanceof Error ? `Reset failed: ${err.message}` : 'Failed to reset collection.');
    }
  };

  const scopedTitles = useMemo(() => {
    if (nav.kind === 'media') {
      return titles.filter((t) => t.mediaType === nav.mediaType);
    }
    if (nav.kind === 'list') {
      return titles.filter((t) => t.listIds.includes(nav.listId));
    }
    if (nav.kind === 'shelf') {
      return titles.filter((t) =>
        t.holdings.some((h) => h.kind === 'physical' && h.shelf === nav.shelfName),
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
        ? lists.find((l) => l.id === nav.listId)?.name ?? 'List'
        : nav.kind === 'shelf'
          ? nav.shelfName
          : 'All Media';

  const collectionSubtitle =
    nav.kind === 'media'
      ? `Matched via ${MEDIA_TYPE_META[nav.mediaType].source}. Track physical copies and digital platforms side by side.`
      : nav.kind === 'list'
        ? lists.find((l) => l.id === nav.listId)?.description ??
          'Custom cross-media List.'
        : nav.kind === 'shelf'
          ? `Physical Holdings located on "${nav.shelfName}".`
          : 'Every Movie, TV Show, Book, Video Game, and Album in your collection.';

  if (loadError) {
    return (
      <main className="content" style={{ maxWidth: 560, margin: '80px auto' }}>
        <div className="panel" role="alert" style={{ padding: 24 }}>
          <h1 style={{ marginTop: 0 }}>Could not load collection</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Bookshelf Beaver stores your collection locally in IndexedDB, and loading failed:
          </p>
          <p>{loadError}</p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            <RefreshCw size={14} />
            Reload
          </button>
        </div>
      </main>
    );
  }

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
              onClick={() => setAddingShelf((v) => !v)}
              title="New Shelf"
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
                placeholder="Shelf name..."
                autoFocus
              />
              <button className="btn btn-primary btn-sm" onClick={handleCreateShelf}>
                Add
              </button>
            </div>
          )}

          {shelves.map((shelf) => {
            const count = titles.filter((t) =>
              t.holdings.some((h) => h.kind === 'physical' && h.shelf === shelf),
            ).length;
            const active = nav.kind === 'shelf' && nav.shelfName === shelf;
            return (
              <button
                key={shelf}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => {
                  setNav({ kind: 'shelf', shelfName: shelf });
                  setPlatformFilter('all');
                }}
              >
                <span className="nav-item-left">
                  <BookOpen size={14} style={{ opacity: 0.7 }} />
                  <span className="nav-item-label">{shelf}</span>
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
              onClick={() => setAddingList((v) => !v)}
              title="New List"
            >
              <Plus size={14} />
            </button>
          </div>

          {addingList && (
            <div style={{ display: 'flex', gap: 4, padding: '0 4px 6px' }}>
              <input
                className="input"
                style={{ padding: '5px 8px', fontSize: 12.5 }}
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateList()}
                placeholder="List name..."
                autoFocus
              />
              <button className="btn btn-primary btn-sm" onClick={handleCreateList}>
                Add
              </button>
            </div>
          )}

          {lists.map((list) => {
            const count = titles.filter((t) => t.listIds.includes(list.id)).length;
            const active = nav.kind === 'list' && nav.listId === list.id;
            return (
              <button
                key={list.id}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => {
                  setNav({ kind: 'list', listId: list.id });
                  setPlatformFilter('all');
                }}
              >
                <span className="nav-item-left">
                  <span className="shelf-dot" style={{ background: list.color }} />
                  <span className="nav-item-label">{list.name}</span>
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
          <button className="nav-item" onClick={() => setShowBackupModal(true)}>
            <span className="nav-item-left">
              <HardDrive size={15} />
              <span className="nav-item-label">Backup &amp; Restore</span>
            </span>
          </button>
          <button className="nav-item" onClick={() => setShowSettingsModal(true)}>
            <span className="nav-item-left">
              <Settings size={15} />
              <span className="nav-item-label">Settings</span>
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
              lists={lists}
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
          lists={lists}
          shelves={shelves}
          onUpdateShelves={persistShelves}
          onClose={() => setSelectedTitleId(null)}
          onUpdate={handleUpdateTitle}
          onDelete={handleDeleteTitle}
          onNotify={notify}
        />
      )}

      {showAddModal && (
        <AddTitleModal
          defaultMediaType={nav.kind === 'media' ? nav.mediaType : 'movie'}
          shelves={shelves}
          onUpdateShelves={persistShelves}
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

      {showBackupModal && (
        <BackupRestoreModal
          onClose={() => setShowBackupModal(false)}
          onRestored={(result) => {
            setTitles(result.collection.titles);
            setLists(result.collection.lists);
            setShelves(result.collection.shelves);
            setSelectedTitleId(null);
            const safetyNote = result.safetySnapshot
              ? ` (Safety Snapshot: ${result.safetySnapshot})`
              : '';
            notify(`Restored ${result.counts.titles} Titles${safetyNote}`);
          }}
          onNotify={notify}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          onClose={() => setShowSettingsModal(false)}
          onNotify={notify}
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
