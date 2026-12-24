import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  Grid3X3,
  List,
  Loader2,
  Search,
  Settings,
  Sparkles
} from 'lucide-react';
import {
  AlternateSource,
  AppSettings,
  BookResult,
  DownloadTask,
  InspectBookResult,
  SearchMode,
  SearchResponse,
  SourceDescriptor
} from '../shared/types';
import { BookCard } from './components/BookCard';
import { BookDetailDrawer } from './components/BookDetailDrawer';
import { BookListRow } from './components/BookListRow';
import { DownloadPanel } from './components/DownloadPanel';
import { LegalAccessPanel } from './components/LegalAccessPanel';
import { SearchBar } from './components/SearchBar';
import { SettingsModal } from './components/SettingsModal';
import { SourceSidebar } from './components/SourceSidebar';

type SortOption = 'relevance' | 'year-desc' | 'year-asc' | 'title' | 'size-asc';
type ActiveTab = 'search' | 'downloads';

const EXAMPLE_QUERIES: Array<{ label: string; query: string; mode: SearchMode }> = [
  { label: 'Pride and Prejudice', query: 'Pride and Prejudice', mode: 'title' },
  { label: 'Calculus Textbook', query: 'Calculus', mode: 'all' },
  { label: 'ISBN 9781947172104', query: '9781947172104', mode: 'isbn' },
  { label: 'Jane Austen', query: 'Jane Austen', mode: 'author' },
  { label: 'Machine Learning', query: 'machine learning', mode: 'all' }
];

export const App: React.FC = () => {
  const [sources, setSources] = useState<SourceDescriptor[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('search');

  const [queryText, setQueryText] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('all');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [directPdfOnly, setDirectPdfOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('relevance');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [selectedBook, setSelectedBook] = useState<BookResult | null>(null);
  const [inspection, setInspection] = useState<InspectBookResult | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const inspectSeq = useRef(0);

  const [downloads, setDownloads] = useState<DownloadTask[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  // Load initial sources, settings, and download queue
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    (async () => {
      try {
        const [loadedSources, loadedSettings, loadedDownloads] = await Promise.all([
          window.openshelf.listSources(),
          window.openshelf.getSettings(),
          window.openshelf.listDownloads()
        ]);
        setSources(loadedSources);
        setSettings(loadedSettings);
        setDirectPdfOnly(loadedSettings.directPdfOnlyDefault);
        setDownloads(loadedDownloads);
        document.documentElement.dataset.theme = loadedSettings.theme;
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : String(err));
      }
    })();

    unsubscribe = window.openshelf.onDownloadUpdated((tasks) => {
      setDownloads(tasks);
    });

    return () => {
      unsubscribe?.();
    };
  }, []);

  const enabledSources = settings?.enabledSources ?? sources.map((s) => s.id);

  const activeDownloadCount = useMemo(
    () =>
      downloads.filter(
        (d) =>
          d.status === 'queued' ||
          d.status === 'resolving' ||
          d.status === 'downloading' ||
          d.status === 'verifying'
      ).length,
    [downloads]
  );

  const runSearch = useCallback(
    async (rawOverride?: string, modeOverride?: SearchMode) => {
      const raw = (rawOverride ?? queryText).trim();
      const mode = modeOverride ?? searchMode;
      if (!raw) return;

      setActiveTab('search');
      setIsSearching(true);
      setSearchError(null);
      setSelectedBook(null);
      setInspection(null);

      try {
        const res = await window.openshelf.executeSearch({
          raw,
          mode,
          enabledSources: settings?.enabledSources,
          maxResultsPerSource: settings?.maxResultsPerSource
        });
        setSearchResponse(res);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSearching(false);
      }
    },
    [queryText, searchMode, settings]
  );

  const handleCancelSearch = async () => {
    await window.openshelf.cancelSearch();
    setIsSearching(false);
  };

  const handleInspectBook = async (book: BookResult) => {
    setSelectedBook(book);
    setInspection(null);
    setInspecting(true);
    const seq = ++inspectSeq.current;
    try {
      const res = await window.openshelf.inspectBook(book);
      if (inspectSeq.current === seq) {
        setInspection(res);
      }
    } catch (err) {
      if (inspectSeq.current === seq) {
        setInspection({
          book,
          reachable: false,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    } finally {
      if (inspectSeq.current === seq) {
        setInspecting(false);
      }
    }
  };

  const handleDownload = async (book: BookResult, customAlt?: AlternateSource) => {
    try {
      await window.openshelf.startDownload({
        book,
        destinationDir: settings?.downloadDir,
        customUrl: customAlt?.downloadUrl,
        sourceName: customAlt?.sourceName,
        downloadUrlType: customAlt?.downloadUrlType,
        format: customAlt?.format || book.format
      });
      showToast(`Added "${book.title.slice(0, 42)}" to Downloads`);
    } catch (err) {
      showToast(`Download failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleToggleSource = async (id: string) => {
    if (!settings) return;
    const set = new Set(settings.enabledSources);
    if (set.has(id)) {
      if (set.size <= 1) {
        showToast('Keep at least one source enabled');
        return;
      }
      set.delete(id);
    } else {
      set.add(id);
    }
    const updated = await window.openshelf.updateSettings({
      enabledSources: Array.from(set)
    });
    setSettings(updated);
  };

  const handleEnableAllSources = async () => {
    if (!settings) return;
    const updated = await window.openshelf.updateSettings({
      enabledSources: sources.map((s) => s.id)
    });
    setSettings(updated);
  };

  const handleSelectDownloadFolder = async () => {
    const picked = await window.openshelf.selectFolder(settings?.downloadDir);
    if (picked) {
      const updated = await window.openshelf.updateSettings({ downloadDir: picked });
      setSettings(updated);
      showToast('Download folder updated');
    }
  };

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    const updated = await window.openshelf.updateSettings(patch);
    setSettings(updated);
    document.documentElement.dataset.theme = updated.theme;
    showToast('Settings saved');
  };

  const filteredAndSortedResults = useMemo(() => {
    const list = searchResponse?.results ?? [];
    const filtered = directPdfOnly
      ? list.filter((b) => b.downloadUrlType === 'direct-pdf' || b.downloadUrlType === 'resolvable')
      : list;

    const copy = [...filtered];
    switch (sortBy) {
      case 'year-desc':
        copy.sort((a, b) => (b.publishedYear ?? 0) - (a.publishedYear ?? 0));
        break;
      case 'year-asc':
        copy.sort((a, b) => (a.publishedYear ?? 9999) - (b.publishedYear ?? 9999));
        break;
      case 'title':
        copy.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case 'size-asc':
        copy.sort((a, b) => (a.fileSizeBytes ?? Number.MAX_SAFE_INTEGER) - (b.fileSizeBytes ?? Number.MAX_SAFE_INTEGER));
        break;
      case 'relevance':
      default:
        copy.sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0));
        break;
    }
    return copy;
  }, [searchResponse, directPdfOnly, sortBy]);

  const mergedCount = searchResponse
    ? Math.max(0, searchResponse.totalRawCount - searchResponse.deduplicatedCount)
    : 0;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div
          className="brand"
          onClick={() => setActiveTab('search')}
          title="OpenShelf PDF Finder"
        >
          <div className="brand-mark">
            <BookOpen size={19} />
          </div>
          <div className="brand-text">
            <span className="brand-title">OpenShelf</span>
            <span className="brand-subtitle">Free Legal PDF Books</span>
          </div>
        </div>

        <SearchBar
          query={queryText}
          mode={searchMode}
          isSearching={isSearching}
          onQueryChange={setQueryText}
          onModeChange={setSearchMode}
          onSubmit={() => void runSearch()}
          onCancel={() => void handleCancelSearch()}
        />

        <div className="topbar-actions">
          <button
            type="button"
            className={`nav-btn ${activeTab === 'search' ? 'active' : ''}`}
            onClick={() => setActiveTab('search')}
          >
            <Search size={15} />
            Discover
          </button>
          <button
            type="button"
            className={`nav-btn ${activeTab === 'downloads' ? 'active' : ''}`}
            onClick={() => setActiveTab('downloads')}
          >
            <Download size={15} />
            Downloads
            {downloads.length > 0 && (
              <span className={`badge-count ${activeDownloadCount > 0 ? 'active-pulse' : ''}`}>
                {activeDownloadCount > 0 ? activeDownloadCount : downloads.length}
              </span>
            )}
          </button>
          <button
            type="button"
            className="nav-btn"
            onClick={() => setShowSettings(true)}
            title="Settings"
          >
            <Settings size={15} />
          </button>
        </div>
      </header>

      <div className="workspace">
        {activeTab === 'search' && (
          <SourceSidebar
            sources={sources}
            enabledSources={enabledSources}
            statuses={searchResponse?.sourceStatuses ?? []}
            isSearching={isSearching}
            directPdfOnly={directPdfOnly}
            onToggleSource={(id) => void handleToggleSource(id)}
            onEnableAll={() => void handleEnableAllSources()}
            onDirectPdfOnlyChange={setDirectPdfOnly}
          />
        )}

        <main className="content">
          {activeTab === 'downloads' ? (
            <DownloadPanel
              tasks={downloads}
              downloadDir={settings?.downloadDir ?? ''}
              onSelectFolder={() => void handleSelectDownloadFolder()}
              onCancel={(id) => void window.openshelf.cancelDownload(id)}
              onRetry={(id) => void window.openshelf.retryDownload(id)}
              onRemove={(id) => void window.openshelf.removeDownload(id)}
              onClearCompleted={() => void window.openshelf.clearCompletedDownloads()}
              onOpenPath={(fp) => void window.openshelf.openPath(fp)}
              onShowInFolder={(fp) => void window.openshelf.showInFolder(fp)}
              onOpenExternal={(url) => void window.openshelf.openExternal(url)}
            />
          ) : (
            <>
              {isSearching && (
                <div className="loading-banner">
                  <Loader2 size={16} className="spinner" />
                  Searching {enabledSources.length} legal open-access repositories simultaneously...
                </div>
              )}

              {searchError && (
                <div className="download-error-box">Search error: {searchError}</div>
              )}

              {!searchResponse && !isSearching && (
                <div className="empty-state">
                  <div className="empty-icon">
                    <BookOpen size={30} />
                  </div>
                  <h1 className="empty-title">Find legally free books</h1>
                  <p className="empty-desc">
                    Search across 22 public-domain, Creative Commons, open-access, and open-source
                    repositories simultaneously — including Internet Archive, Open Library, Project
                    Gutenberg, Standard Ebooks, DOAB, OAPEN, OpenStax, LibreTexts, Zenodo, HAL,
                    OpenAlex, CORE, arXiv, NCBI Bookshelf, Wikisource, Free Programming Books, and
                    GitHub Open Books.
                  </p>
                  <div className="example-chips">
                    {EXAMPLE_QUERIES.map((ex) => (
                      <button
                        key={ex.label}
                        type="button"
                        className="example-chip"
                        onClick={() => {
                          setQueryText(ex.query);
                          setSearchMode(ex.mode);
                          void runSearch(ex.query, ex.mode);
                        }}
                      >
                        <Sparkles size={12} />
                        {ex.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchResponse && !isSearching && (
                <>
                  <div className="results-header">
                    <div className="results-summary">
                      <h2 className="results-title">
                        {filteredAndSortedResults.length}{' '}
                        {filteredAndSortedResults.length === 1 ? 'book' : 'books'}
                      </h2>
                      {searchResponse.query.detectedType !== 'text' && (
                        <span className="pill accent">
                          Detected {searchResponse.query.detectedType.toUpperCase()}
                        </span>
                      )}
                      {mergedCount > 0 && (
                        <span className="pill warm">
                          {mergedCount} {mergedCount === 1 ? 'duplicate' : 'duplicates'} merged
                        </span>
                      )}
                      <span className="pill">
                        {(searchResponse.durationMs / 1000).toFixed(1)}s
                      </span>
                    </div>

                    <div className="results-controls">
                      <select
                        className="sort-select"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortOption)}
                        aria-label="Sort results"
                      >
                        <option value="relevance">Sort: Relevance</option>
                        <option value="year-desc">Sort: Newest first</option>
                        <option value="year-asc">Sort: Oldest first</option>
                        <option value="title">Sort: Title A–Z</option>
                        <option value="size-asc">Sort: Smallest PDF</option>
                      </select>

                      <div className="view-toggle">
                        <button
                          type="button"
                          className={viewMode === 'grid' ? 'active' : ''}
                          onClick={() => setViewMode('grid')}
                          title="Grid view"
                        >
                          <Grid3X3 size={14} />
                        </button>
                        <button
                          type="button"
                          className={viewMode === 'list' ? 'active' : ''}
                          onClick={() => setViewMode('list')}
                          title="List view"
                        >
                          <List size={14} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {filteredAndSortedResults.length === 0 ? (
                    <div className="empty-state" style={{ paddingTop: 24, maxWidth: 720 }}>
                      <h3 className="empty-title">No matching free copies found</h3>
                      <p className="empty-desc">
                        This title may be commercial-only or copyrighted. Try broadening your terms,
                        disabling &ldquo;Direct ready only&rdquo;, or use one of the legal access
                        options below.
                      </p>
                      <LegalAccessPanel
                        query={searchResponse.query.raw}
                        onOpenExternal={(u) => void window.openshelf.openExternal(u)}
                      />
                    </div>
                  ) : (
                    <>
                      {viewMode === 'grid' ? (
                        <div className="book-grid">
                          {filteredAndSortedResults.map((book) => (
                            <BookCard
                              key={book.id}
                              book={book}
                              selected={selectedBook?.id === book.id}
                              onInspect={(b) => void handleInspectBook(b)}
                              onDownload={(b) => void handleDownload(b)}
                              onOpenExternal={(u) => void window.openshelf.openExternal(u)}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="book-list">
                          {filteredAndSortedResults.map((book) => (
                            <BookListRow
                              key={book.id}
                              book={book}
                              selected={selectedBook?.id === book.id}
                              onInspect={(b) => void handleInspectBook(b)}
                              onDownload={(b) => void handleDownload(b)}
                              onOpenExternal={(u) => void window.openshelf.openExternal(u)}
                            />
                          ))}
                        </div>
                      )}
                      <LegalAccessPanel
                        query={searchResponse.query.raw}
                        compact
                        onOpenExternal={(u) => void window.openshelf.openExternal(u)}
                      />
                    </>
                  )}
                </>
              )}
            </>
          )}
        </main>
      </div>

      {selectedBook && (
        <BookDetailDrawer
          book={selectedBook}
          inspection={inspection}
          inspecting={inspecting}
          downloadDir={settings?.downloadDir ?? ''}
          onClose={() => {
            setSelectedBook(null);
            setInspection(null);
          }}
          onDownload={(b, alt) => void handleDownload(b, alt)}
          onChooseFolder={() => void handleSelectDownloadFolder()}
          onOpenExternal={(u) => void window.openshelf.openExternal(u)}
        />
      )}

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          onSave={(patch) => void handleSaveSettings(patch)}
          onClose={() => setShowSettings(false)}
          onPickFolder={(current) => window.openshelf.selectFolder(current)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
};
