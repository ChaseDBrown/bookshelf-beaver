import { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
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
  Trash2,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import {
  collectPlatformOptions,
  filterTitles,
  scopeTitlesByNav,
  sortTitles,
  type ActiveNav,
  type MatchFilter,
  type OwnershipFilter,
  type SortPreference,
} from './domain/collectionQueries';
import {
  LIST_COLORS,
  MEDIA_TYPE_META,
  type List,
  type MediaType,
  type ThemeId,
  type Title,
} from './domain/types';
import { CollectionService } from './services/CollectionService';
import { SettingsService } from './services/SettingsService';
import { AddTitleModal } from './components/AddTitleModal';
import {
  CollectionView,
  type ViewMode,
} from './components/CollectionView';
import { DashboardView } from './components/DashboardView';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { ImportWizardModal } from './components/ImportWizardModal';
import { SettingsModal } from './components/SettingsModal';
import { StartFreshModal } from './components/StartFreshModal';
import { TitleDetailModal } from './components/TitleDetailModal';
import { MetadataSourceBadge } from './components/MetadataSourceBadge';
import { TmdbAttribution } from './components/TmdbAttribution';

const THEMES: { id: ThemeId; label: string; swatch: string }[] = [
  { id: 'warm-bookshelf', label: 'Warm Bookshelf', swatch: '#f6f0e4' },
  { id: 'cinema-dark', label: 'Cinema Dark', swatch: '#0e1116' },
  { id: 'clean-catalog', label: 'Clean Catalog', swatch: '#ffffff' },
];

const MEDIA_NAV: { type: MediaType; icon: typeof Film }[] = [
  { type: 'movie', icon: Film },
  { type: 'tv', icon: Tv },
  { type: 'book', icon: BookOpen },
  { type: 'comic', icon: BookMarked },
  { type: 'game', icon: Gamepad2 },
  { type: 'music', icon: Disc3 },
];

function isSameNav(a: ActiveNav, b: ActiveNav): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'home':
    case 'all':
      return true;
    case 'media':
      return a.mediaType === (b as { kind: 'media'; mediaType: MediaType }).mediaType;
    case 'list':
      return a.listId === (b as { kind: 'list'; listId: string }).listId;
    case 'shelf':
      return a.shelfName === (b as { kind: 'shelf'; shelfName: string }).shelfName;
  }
}

export function App() {
  const [titles, setTitles] = useState<Title[]>([]);
  const [lists, setLists] = useState<List[]>([]);
  const [shelves, setShelves] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [theme, setTheme] = useState<ThemeId>(() => SettingsService.getTheme());
  const [demoMode, setDemoMode] = useState<boolean>(() => SettingsService.isDemoMode());

  const [nav, setNav] = useState<ActiveNav>({ kind: 'home' });
  const [searchQuery, setSearchQuery] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [sort, setSort] = useState<SortPreference>(() => SettingsService.getSortPreference());
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  const [selectedTitleId, setSelectedTitleId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showStartFreshModal, setShowStartFreshModal] = useState(false);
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
    SettingsService.saveTheme(theme);
  }, [theme]);

  const handleSortChange = (next: SortPreference) => {
    setSort(next);
    SettingsService.saveSortPreference(next);
  };

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const persistTitles = async (next: Title[]): Promise<boolean> => {
    try {
      const saved = await CollectionService.saveTitles(next);
      setTitles(saved);
      return true;
    } catch (err) {
      notify(err instanceof Error ? `Save failed: ${err.message}` : 'Failed to save Titles.');
      return false;
    }
  };

  const persistLists = async (next: List[]): Promise<boolean> => {
    try {
      const saved = await CollectionService.saveLists(next);
      setLists(saved);
      return true;
    } catch (err) {
      notify(err instanceof Error ? `Save failed: ${err.message}` : 'Failed to save Lists.');
      return false;
    }
  };

  const persistShelves = async (next: string[]): Promise<boolean> => {
    try {
      const saved = await CollectionService.saveShelves(next);
      setShelves(saved);
      return true;
    } catch (err) {
      notify(err instanceof Error ? `Save failed: ${err.message}` : 'Failed to save Shelves.');
      return false;
    }
  };

  const handleUpdateTitle = (updated: Title) => {
    void persistTitles(titles.map((t) => (t.id === updated.id ? updated : t)));
  };

  const handleDeleteTitle = async (id: string) => {
    const target = titles.find((t) => t.id === id);
    const ok = await persistTitles(titles.filter((t) => t.id !== id));
    if (ok && target) notify(`Deleted "${target.title}"`);
  };

  const handleCreateTitle = async (newTitle: Title) => {
    const ok = await persistTitles([newTitle, ...titles]);
    if (ok) notify(`Added "${newTitle.title}"`);
  };

  const handleCreateList = async () => {
    if (!newListName.trim()) return;
    const color = LIST_COLORS[lists.length % LIST_COLORS.length];
    const list = CollectionService.createList(newListName, color);
    const ok = await persistLists([...lists, list]);
    if (!ok) return;
    setNewListName('');
    setAddingList(false);
    navigateTo({ kind: 'list', listId: list.id });
    notify(`Created List "${list.name}"`);
  };

  const handleCreateShelf = async () => {
    const trimmed = newShelfName.trim();
    if (!trimmed) return;
    if (!shelves.includes(trimmed)) {
      const ok = await persistShelves([...shelves, trimmed]);
      if (!ok) return;
    }
    setNewShelfName('');
    setAddingShelf(false);
    navigateTo({ kind: 'shelf', shelfName: trimmed });
    notify(`Created Shelf "${trimmed}"`);
  };

  const handleStartFresh = async () => {
    await CollectionService.clearCollection();
    SettingsService.setDemoMode(false);
    setTitles([]);
    setLists([]);
    setShelves([]);
    setSelectedTitleId(null);
    navigateTo({ kind: 'home' });
    setDemoMode(false);
    setShowStartFreshModal(false);
    notify('Cleared collection and left demo mode');
  };

  const handleResetDemo = async () => {
    try {
      const state = await CollectionService.resetToSeed();
      SettingsService.setDemoMode(true);
      setTitles(state.titles);
      setLists(state.lists);
      setShelves(state.shelves);
      setSelectedTitleId(null);
      setDemoMode(true);
      notify('Reset sample collection');
    } catch (err) {
      notify(err instanceof Error ? `Reset failed: ${err.message}` : 'Failed to reset collection.');
    }
  };

  const scopedTitles = useMemo(() => scopeTitlesByNav(titles, nav), [titles, nav]);

  const allPlatforms = useMemo(() => collectPlatformOptions(scopedTitles), [scopedTitles]);

  const filteredTitles = useMemo(
    () =>
      filterTitles(scopedTitles, {
        ownershipFilter,
        platformFilter,
        matchFilter,
        searchQuery,
      }),
    [scopedTitles, ownershipFilter, platformFilter, matchFilter, searchQuery],
  );

  const sortedTitles = useMemo(
    () => sortTitles(filteredTitles, sort),
    [filteredTitles, sort],
  );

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

  const navigateTo = (next: ActiveNav) => {
    if (isSameNav(nav, next)) return;
    setNav(next);
    clearFilters();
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
    nav.kind === 'media' ? (
      <>
        Matched via <MetadataSourceBadge source={MEDIA_TYPE_META[nav.mediaType].source} />. Track
        physical copies and digital platforms side by side.
      </>
    ) : nav.kind === 'list' ? (
      lists.find((l) => l.id === nav.listId)?.description ?? 'Custom cross-media List.'
    ) : nav.kind === 'shelf' ? (
      `Physical Holdings located on "${nav.shelfName}".`
    ) : (
      'Every Movie, TV Show, Book, Comic Series, Video Game, and Album in your collection.'
    );

  if (loadError) {
    return (
      <main className="content error-state">
        <div className="panel error-state-panel" role="alert">
          <h1>Could not load collection</h1>
          <p className="error-state-muted">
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
            onClick={() => navigateTo({ kind: 'home' })}
          >
            <span className="nav-item-left">
              <Home size={16} />
              <span className="nav-item-label">Dashboard</span>
            </span>
          </button>
          <button
            className={`nav-item ${nav.kind === 'all' ? 'active' : ''}`}
            onClick={() => navigateTo({ kind: 'all' })}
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
                onClick={() => navigateTo({ kind: 'media', mediaType: type })}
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
                onClick={() => navigateTo({ kind: 'shelf', shelfName: shelf })}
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
                onClick={() => navigateTo({ kind: 'list', listId: list.id })}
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
          {demoMode ? (
            <button className="nav-item" onClick={() => setShowStartFreshModal(true)}>
              <span className="nav-item-left">
                <Trash2 size={15} />
                <span className="nav-item-label">Start Fresh</span>
              </span>
            </button>
          ) : (
            <button className="nav-item" onClick={handleResetDemo}>
              <span className="nav-item-left">
                <RefreshCw size={15} />
                <span className="nav-item-label">Reset Sample Data</span>
              </span>
            </button>
          )}
          <TmdbAttribution variant="sidebar" />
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
              placeholder="Search titles, directors, authors, writers, runs, platforms..."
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
                navigateTo(target === 'all' ? { kind: 'all' } : { kind: 'media', mediaType: target });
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
              titles={sortedTitles}
              allPlatforms={allPlatforms}
              lists={lists}
              ownershipFilter={ownershipFilter}
              onOwnershipFilterChange={setOwnershipFilter}
              platformFilter={platformFilter}
              onPlatformFilterChange={setPlatformFilter}
              matchFilter={matchFilter}
              onMatchFilterChange={setMatchFilter}
              sort={sort}
              onSortChange={handleSortChange}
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
          existingLists={lists}
          demoMode={demoMode}
          onClose={() => setShowImportModal(false)}
          onCommit={async (nextTitles, nextLists, summary) => {
            const titlesOk = await persistTitles(nextTitles);
            const listsOk = nextLists.length !== lists.length ? await persistLists(nextLists) : true;
            if (titlesOk && listsOk) notify(summary);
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
          onStartFresh={() => {
            setShowSettingsModal(false);
            setShowStartFreshModal(true);
          }}
        />
      )}

      {showStartFreshModal && (
        <StartFreshModal
          onClose={() => setShowStartFreshModal(false)}
          onConfirm={handleStartFresh}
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
