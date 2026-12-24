import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { parseYear, stripHtml } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface LibreTextsBook {
  bookID?: string;
  title?: string;
  author?: string;
  affiliation?: string;
  library?: string;
  subject?: string;
  license?: string;
  thumbnail?: string;
  summary?: string;
  lastUpdated?: string;
  links?: {
    online?: string;
    pdf?: string;
  };
}

interface LibreTextsResponse {
  books?: LibreTextsBook[];
}

const CATALOG_URL = 'https://commons.libretexts.org/api/v1/commons/catalog?limit=5000';
const CACHE_TTL_MS = 60 * 60 * 1000;
const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'by', 'with', 'from'
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

export class LibreTextsSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'libretexts',
    name: 'LibreTexts',
    description: 'Over 4,000 open-access academic textbooks with direct compiled PDF downloads.',
    homepage: 'https://commons.libretexts.org',
    licenseSummary: 'CC / Open License',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  private cache: { expiresAt: number; books: BookResult[] } | null = null;
  private inflight: Promise<BookResult[]> | null = null;

  constructor(private readonly http: HttpClient) {}

  private async loadCatalog(signal?: AbortSignal, timeoutMs?: number): Promise<BookResult[]> {
    if (this.cache && this.cache.expiresAt > Date.now()) {
      return this.cache.books;
    }
    if (this.inflight) {
      return this.inflight;
    }

    const loadPromise = (async () => {
      const data = await this.http.getJson<LibreTextsResponse>(CATALOG_URL, {
        timeoutMs: Math.max(timeoutMs ?? 12000, 15000),
        signal
      });
      const books: BookResult[] = [];
      for (const b of data.books ?? []) {
        if (!b.bookID || !b.title || !b.links?.pdf) continue;
        const authors = b.author
          ? b.author
              .split(/\s*[,;]\s*|\s+and\s+/i)
              .map((a) => a.trim())
              .filter(Boolean)
          : [];
        const descParts = [
          b.subject ? `Subject: ${b.subject}.` : '',
          b.affiliation ? `Institution: ${b.affiliation}.` : '',
          stripHtml(b.summary) || ''
        ].filter(Boolean);

        books.push({
          id: `libretexts:${b.bookID}`,
          title: b.title.trim(),
          authors,
          coverUrl: b.thumbnail || undefined,
          identifiers: {},
          publishedYear: parseYear(b.lastUpdated),
          format: 'PDF',
          sourceId: this.descriptor.id,
          sourceName: this.descriptor.name,
          sourceUrl: b.links.online || `https://commons.libretexts.org/book/${b.bookID}`,
          downloadUrl: b.links.pdf,
          downloadUrlType: 'direct-pdf',
          license: b.license || 'Open License (LibreTexts)',
          description: descParts.join(' ') || undefined,
          alternateSources: []
        });
      }
      this.cache = { expiresAt: Date.now() + CACHE_TTL_MS, books };
      return books;
    })();

    this.inflight = loadPromise;
    try {
      return await loadPromise;
    } finally {
      this.inflight = null;
    }
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const catalog = await this.loadCatalog(options.signal, options.timeoutMs);
    const effective =
      query.titleHint && query.mode === 'all' ? query.titleHint : query.cleanQuery || query.trimmed;
    const tokens = tokenize(effective);
    if (tokens.length === 0) return [];

    const scored: Array<{ book: BookResult; score: number }> = [];
    for (const book of catalog) {
      const hay =
        query.mode === 'title'
          ? book.title.toLowerCase()
          : query.mode === 'author'
            ? book.authors.join(' ').toLowerCase()
            : `${book.title} ${book.authors.join(' ')} ${book.description ?? ''}`.toLowerCase();

      const matched = tokens.filter((t) => hay.includes(t)).length;
      const required = tokens.length <= 2 ? tokens.length : Math.ceil(tokens.length * 0.65);
      if (matched < required) continue;

      let score = matched * 10;
      if (book.title.toLowerCase().includes(effective.toLowerCase())) score += 20;
      scored.push({ book, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, options.maxResults).map((s) => s.book);
  }
}
