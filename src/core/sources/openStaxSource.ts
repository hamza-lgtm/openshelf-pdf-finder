import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import {
  isbn10To13,
  isbn13To10,
  normalizeIsbn,
  parseYear,
  stripHtml
} from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface OpenStaxAuthor {
  value?: {
    name?: string;
  };
}

interface OpenStaxBook {
  id: number;
  title?: string;
  book_state?: string;
  cover_url?: string;
  high_resolution_pdf_url?: string;
  low_resolution_pdf_url?: string;
  digital_isbn_10?: string;
  digital_isbn_13?: string;
  print_isbn_10?: string;
  print_isbn_13?: string;
  authors?: OpenStaxAuthor[];
  publish_date?: string;
  created?: string;
  meta?: {
    html_url?: string;
    search_description?: string;
    locale?: string;
  };
}

interface OpenStaxResponse {
  items?: OpenStaxBook[];
}

const CACHE_TTL_MS = 30 * 60 * 1000;

export class OpenStaxSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'openstax',
    name: 'OpenStax',
    description: 'Peer-reviewed, openly licensed (CC-BY) college textbooks published by Rice University.',
    homepage: 'https://openstax.org',
    licenseSummary: 'CC-BY 4.0',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn']
  };

  private catalogCache: { expiresAt: number; books: BookResult[] } | null = null;

  constructor(private readonly http: HttpClient) {}

  private async loadCatalog(signal?: AbortSignal, timeoutMs?: number): Promise<BookResult[]> {
    if (this.catalogCache && this.catalogCache.expiresAt > Date.now()) {
      return this.catalogCache.books;
    }

    const url =
      'https://openstax.org/apps/cms/api/v2/pages/?type=books.Book&fields=title,book_state,cover_url,high_resolution_pdf_url,digital_isbn_13,print_isbn_13,authors,publish_date,created&limit=200';
    const data = await this.http.getJson<OpenStaxResponse>(url, {
      timeoutMs: timeoutMs ?? 12000,
      signal
    });

    const books: BookResult[] = [];
    for (const item of data.items ?? []) {
      if (item.book_state !== 'live') continue;
      const pdfUrl = item.high_resolution_pdf_url || item.low_resolution_pdf_url;
      if (!pdfUrl || !item.title) continue;

      const rawIsbn13 = item.digital_isbn_13 || item.print_isbn_13;
      const rawIsbn10 = item.digital_isbn_10 || item.print_isbn_10;
      const isbn13 = rawIsbn13 ? normalizeIsbn(rawIsbn13) : rawIsbn10 ? isbn10To13(rawIsbn10) : undefined;
      const isbn10 = rawIsbn10 ? normalizeIsbn(rawIsbn10) : isbn13 ? isbn13To10(isbn13) : undefined;

      const authors = (item.authors ?? [])
        .map((a) => a.value?.name?.trim())
        .filter((n): n is string => Boolean(n));

      books.push({
        id: `openstax:${item.id}`,
        title: item.title.trim(),
        authors,
        coverUrl: item.cover_url || undefined,
        isbn10,
        isbn13,
        identifiers: {},
        publishedYear: parseYear(item.publish_date || item.created),
        format: 'PDF',
        fileSizeBytes: undefined,
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: item.meta?.html_url || 'https://openstax.org/subjects',
        downloadUrl: pdfUrl,
        downloadUrlType: 'direct-pdf',
        license: 'CC-BY 4.0',
        description: stripHtml(item.meta?.search_description),
        language: item.meta?.locale || 'en',
        alternateSources: []
      });
    }

    this.catalogCache = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      books
    };
    return books;
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const catalog = await this.loadCatalog(options.signal, options.timeoutMs);
    const terms = query.trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];

    const matches = catalog.filter((book) => {
      if (query.detectedType === 'isbn13' || query.detectedType === 'isbn10' || query.mode === 'isbn') {
        const needle = query.isbn13 || query.isbn10 || normalizeIsbn(query.trimmed);
        if (!needle) return false;
        return book.isbn13 === needle || book.isbn10 === needle;
      }
      if (query.mode === 'title') {
        const hay = book.title.toLowerCase();
        return terms.every((t) => hay.includes(t));
      }
      if (query.mode === 'author') {
        const hay = book.authors.join(' ').toLowerCase();
        return terms.every((t) => hay.includes(t));
      }
      const hay = `${book.title} ${book.authors.join(' ')} ${book.description ?? ''} ${book.isbn13 ?? ''} ${book.isbn10 ?? ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });

    return matches.slice(0, options.maxResults);
  }
}
