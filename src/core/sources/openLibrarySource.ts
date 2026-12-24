import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import {
  isValidIsbn10,
  isValidIsbn13,
  isbn10To13,
  isbn13To10,
  normalizeIsbn,
  parseYear
} from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';
import { IaMetadataResolver } from './iaMetadataResolver';

interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  isbn?: string[];
  cover_i?: number;
  ia?: string[];
  ebook_access?: string;
  public_scan_b?: boolean;
  oclc?: string[];
  lccn?: string[];
  language?: string[];
}

interface OpenLibraryResponse {
  docs?: OpenLibraryDoc[];
}

function pickIsbns(list?: string[]): { isbn10?: string; isbn13?: string } {
  let isbn10: string | undefined;
  let isbn13: string | undefined;
  for (const raw of list ?? []) {
    const clean = normalizeIsbn(raw);
    if (!isbn13 && clean.length === 13 && isValidIsbn13(clean)) isbn13 = clean;
    if (!isbn10 && clean.length === 10 && isValidIsbn10(clean)) isbn10 = clean;
    if (isbn10 && isbn13) break;
  }
  if (!isbn13 && isbn10) isbn13 = isbn10To13(isbn10);
  if (!isbn10 && isbn13) isbn10 = isbn13To10(isbn13);
  return { isbn10, isbn13 };
}

function pickBestIaId(ids?: string[]): string | undefined {
  if (!ids || ids.length === 0) return undefined;
  // Filter out audiobook/librivox entries when selecting a text scan.
  const textCandidates = ids.filter((id) => {
    const low = id.toLowerCase();
    return !low.includes('librivox') && !low.startsWith('bwb_');
  });
  return textCandidates[0] ?? ids[0];
}

export class OpenLibrarySource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'open-library',
    name: 'Open Library',
    description: 'Open catalog linked to public-scan editions downloadable via Internet Archive (no lending/DRM items).',
    homepage: 'https://openlibrary.org',
    licenseSummary: 'Public Scan / Open Access',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn', 'identifier']
  };

  constructor(
    private readonly http: HttpClient,
    private readonly resolver: IaMetadataResolver
  ) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const params = new URLSearchParams({
      ebook_access: 'public',
      limit: String(Math.min(Math.max(options.maxResults, 1), 30)),
      fields: 'key,title,author_name,first_publish_year,isbn,cover_i,ia,ebook_access,public_scan_b,oclc,lccn,language'
    });

    if (query.detectedType === 'isbn13' || query.detectedType === 'isbn10' || query.mode === 'isbn') {
      params.set('isbn', query.isbn13 || query.isbn10 || query.trimmed);
    } else if (query.detectedType === 'openlibrary' && query.openLibraryKey) {
      params.set('q', query.openLibraryKey);
    } else if (query.mode === 'title') {
      params.set('title', query.trimmed);
    } else if (query.mode === 'author') {
      params.set('author', query.trimmed);
    } else {
      params.set('q', query.trimmed);
    }

    const url = `https://openlibrary.org/search.json?${params.toString()}`;
    const data = await this.http.getJson<OpenLibraryResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    for (const doc of data.docs ?? []) {
      // Strictly require public access or verified public scan.
      if (doc.ebook_access !== 'public' && doc.public_scan_b !== true) continue;
      const iaId = pickBestIaId(doc.ia);
      if (!iaId) continue;

      const olKey = doc.key ? doc.key.split('/').pop() : undefined;
      const { isbn10, isbn13 } = pickIsbns(doc.isbn);
      const sourceUrl = doc.key
        ? `https://openlibrary.org${doc.key}`
        : `https://archive.org/details/${encodeURIComponent(iaId)}`;

      results.push({
        id: `ol:${olKey || iaId}`,
        title: doc.title?.trim() || iaId,
        authors: (doc.author_name ?? []).map((a) => a.trim()).filter(Boolean),
        coverUrl: doc.cover_i
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
          : `https://archive.org/services/img/${encodeURIComponent(iaId)}`,
        isbn10,
        isbn13,
        identifiers: {
          iaId,
          openLibraryKey: olKey,
          oclc: doc.oclc?.[0],
          lccn: doc.lccn?.[0]
        },
        publishedYear: parseYear(doc.first_publish_year),
        format: 'PDF',
        fileSizeBytes: undefined,
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl,
        downloadUrl: undefined,
        downloadUrlType: 'resolvable',
        license: 'Public Domain / Public Scan',
        language: doc.language?.[0],
        alternateSources: []
      });
    }

    return results;
  }

  async resolveDownload(book: BookResult, signal?: AbortSignal): Promise<Partial<BookResult>> {
    const iaId = book.identifiers.iaId;
    if (!iaId) {
      return { downloadUrlType: 'landing-page', downloadUrl: book.sourceUrl };
    }
    const resolved = await this.resolver.resolveBestPdf(iaId, signal);
    if (!resolved) {
      return { downloadUrlType: 'landing-page', downloadUrl: book.sourceUrl };
    }
    return {
      downloadUrl: resolved.downloadUrl,
      downloadUrlType: 'direct-pdf',
      fileSizeBytes: resolved.fileSizeBytes
    };
  }
}
