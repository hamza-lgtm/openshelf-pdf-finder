export type SearchMode = 'all' | 'title' | 'author' | 'isbn' | 'identifier';

export type DownloadUrlType = 'direct-pdf' | 'resolvable' | 'landing-page';

export interface BookIdentifiers {
  doi?: string;
  arxivId?: string;
  iaId?: string;
  openLibraryKey?: string;
  oclc?: string;
  lccn?: string;
  githubRepo?: string;
}

export interface AlternateSource {
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  downloadUrl?: string;
  downloadUrlType: DownloadUrlType;
  fileSizeBytes?: number;
  license?: string;
  format?: string;
}

export interface BookResult {
  id: string;
  title: string;
  authors: string[];
  coverUrl?: string;
  isbn10?: string;
  isbn13?: string;
  identifiers: BookIdentifiers;
  publishedYear?: number;
  format: string;
  fileSizeBytes?: number;
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  downloadUrl?: string;
  downloadUrlType: DownloadUrlType;
  license?: string;
  description?: string;
  language?: string;
  alternateSources: AlternateSource[];
  relevanceScore?: number;
}

export interface SearchQuery {
  raw: string;
  mode: SearchMode;
  enabledSources?: string[];
  maxResultsPerSource?: number;
}

export type DetectedQueryType = 'text' | 'isbn10' | 'isbn13' | 'doi' | 'arxiv' | 'openlibrary' | 'ia';

export interface ParsedQuery {
  raw: string;
  trimmed: string;
  cleanQuery?: string;
  titleHint?: string;
  authorHint?: string;
  mode: SearchMode;
  detectedType: DetectedQueryType;
  isbn10?: string;
  isbn13?: string;
  doi?: string;
  arxivId?: string;
  openLibraryKey?: string;
  iaId?: string;
}

export interface SourceDescriptor {
  id: string;
  name: string;
  description: string;
  homepage: string;
  licenseSummary: string;
  defaultEnabled: boolean;
  supportsModes: SearchMode[];
}

export interface SourceSearchStatus {
  sourceId: string;
  sourceName: string;
  status: 'ok' | 'error' | 'timeout' | 'skipped';
  count: number;
  durationMs: number;
  error?: string;
}

export interface SearchResponse {
  query: ParsedQuery;
  results: BookResult[];
  sourceStatuses: SourceSearchStatus[];
  totalRawCount: number;
  deduplicatedCount: number;
  durationMs: number;
}

export type DownloadStatus =
  | 'queued'
  | 'resolving'
  | 'downloading'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadTask {
  id: string;
  bookId: string;
  title: string;
  authors: string[];
  sourceName: string;
  sourceUrl: string;
  downloadUrl?: string;
  destinationDir: string;
  filePath?: string;
  fileName: string;
  status: DownloadStatus;
  downloadedBytes: number;
  totalBytes?: number;
  speedBytesPerSec: number;
  error?: string;
  startedAt: number;
  completedAt?: number;
}

export interface AppSettings {
  downloadDir: string;
  enabledSources: string[];
  knownSources?: string[];
  maxResultsPerSource: number;
  openAlexApiKey: string;
  githubToken: string;
  googleBooksApiKey: string;
  coreApiKey: string;
  bhlApiKey: string;
  contactEmail: string;
  theme: 'light' | 'dark';
  directPdfOnlyDefault: boolean;
}

export interface DownloadStartRequest {
  book: BookResult;
  destinationDir?: string;
  customUrl?: string;
  sourceName?: string;
  downloadUrlType?: DownloadUrlType;
  format?: string;
}

export interface InspectBookResult {
  book: BookResult;
  reachable?: boolean;
  contentType?: string;
  statusCode?: number;
  error?: string;
}

export interface OpenShelfApi {
  listSources(): Promise<SourceDescriptor[]>;
  executeSearch(query: SearchQuery): Promise<SearchResponse>;
  cancelSearch(): Promise<void>;
  inspectBook(book: BookResult): Promise<InspectBookResult>;
  startDownload(req: DownloadStartRequest): Promise<DownloadTask>;
  cancelDownload(id: string): Promise<void>;
  retryDownload(id: string): Promise<DownloadTask | null>;
  removeDownload(id: string): Promise<void>;
  clearCompletedDownloads(): Promise<void>;
  listDownloads(): Promise<DownloadTask[]>;
  onDownloadUpdated(callback: (tasks: DownloadTask[]) => void): () => void;
  selectFolder(defaultPath?: string): Promise<string | null>;
  openExternal(url: string): Promise<void>;
  openPath(filePath: string): Promise<string>;
  showInFolder(filePath: string): Promise<void>;
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
}
