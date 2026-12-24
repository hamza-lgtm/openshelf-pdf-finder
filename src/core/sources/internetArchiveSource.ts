import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import {
  isValidIsbn10,
  isValidIsbn13,
  isbn10To13,
  isbn13To10,
  normalizeIsbn,
  parseYear,
  stripHtml
} from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';
import { IaMetadataResolver } from './iaMetadataResolver';

interface IaDoc {
  identifier?: string;
  title?: string | string[];
  creator?: string | string[];
  year?: string | number;
  date?: string;
  isbn?: string | string[];
  description?: string | string[];
  language?: string | string[];
  licenseurl?: string;
  downloads?: number;
  item_size?: number;
  'access-restricted-item'?: string | boolean;
}

interface IaSearchResponse {
  response?: {
    docs?: IaDoc[];
  };
}

function toStringArray(val?: string | string[]): string[] {
  if (!val) return [];
  return Array.isArray(val) ? val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : [val];
}

function extractIsbns(raw?: string | string[]): { isbn10?: string; isbn13?: string } {
  let isbn10: string | undefined;
  let isbn13: string | undefined;
  for (const item of toStringArray(raw)) {
    const clean = normalizeIsbn(item);
    if (!isbn13 && clean.length === 13 && isValidIsbn13(clean)) isbn13 = clean;
    if (!isbn10 && clean.length === 10 && isValidIsbn10(clean)) isbn10 = clean;
  }
  if (!isbn13 && isbn10) isbn13 = isbn10To13(isbn10);
  if (!isbn10 && isbn13) isbn10 = isbn13To10(isbn13);
  return { isbn10, isbn13 };
}

function escapeQueryTerm(term: string): string {
  return term.replace(/["\\]/g, ' ').trim();
}

export class InternetArchiveSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'internet-archive',
    name: 'Internet Archive',
    description: 'Non-profit digital library of public-domain and open-access texts (borrow-only/DRM items excluded).',
    homepage: 'https://archive.org',
    licenseSummary: 'Public Domain / Open Access',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn', 'identifier']
  };

  constructor(
    private readonly http: HttpClient,
    private readonly resolver: IaMetadataResolver
  ) {}

  private buildQuery(query: ParsedQuery): string {
    const legalFilter = 'mediatype:texts AND format:pdf AND NOT access-restricted-item:true';
    const q = escapeQueryTerm(query.trimmed);

    if (query.detectedType === 'ia' && query.iaId) {
      return `identifier:"${escapeQueryTerm(query.iaId)}" AND ${legalFilter}`;
    }
    if (query.detectedType === 'isbn13' || query.detectedType === 'isbn10' || query.mode === 'isbn') {
      const isbnParts: string[] = [];
      if (query.isbn13) isbnParts.push(`isbn:${query.isbn13}`);
      if (query.isbn10) isbnParts.push(`isbn:${query.isbn10}`);
      if (isbnParts.length === 0) isbnParts.push(`isbn:"${q}"`);
      return `(${isbnParts.join(' OR ')}) AND ${legalFilter}`;
    }
    if (query.mode === 'title') {
      return `title:("${q}") AND ${legalFilter}`;
    }
    if (query.mode === 'author') {
      return `creator:("${q}") AND ${legalFilter}`;
    }
    return `(${q}) AND ${legalFilter}`;
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const iaQuery = this.buildQuery(query);
    const params = new URLSearchParams({
      q: iaQuery,
      rows: String(Math.min(Math.max(options.maxResults, 1), 30)),
      output: 'json',
      'sort[]': 'downloads desc'
    });
    for (const fl of ['identifier', 'title', 'creator', 'year', 'date', 'isbn', 'description', 'language', 'licenseurl', 'access-restricted-item']) {
      params.append('fl[]', fl);
    }

    const url = `https://archive.org/advancedsearch.php?${params.toString()}`;
    const data = await this.http.getJson<IaSearchResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const docs = data.response?.docs ?? [];
    const results: BookResult[] = [];

    for (const doc of docs) {
      const id = doc.identifier?.trim();
      if (!id) continue;
      // Strict double-check: never expose access-restricted / borrow-only items.
      if (doc['access-restricted-item'] === true || String(doc['access-restricted-item']).toLowerCase() === 'true') {
        continue;
      }

      const title = toStringArray(doc.title)[0]?.trim() || id;
      const authors = toStringArray(doc.creator).map((a) => a.trim());
      const { isbn10, isbn13 } = extractIsbns(doc.isbn);
      const desc = stripHtml(toStringArray(doc.description)[0]);
      const lang = toStringArray(doc.language)[0];

      results.push({
        id: `ia:${id}`,
        title,
        authors,
        coverUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        isbn10,
        isbn13,
        identifiers: { iaId: id },
        publishedYear: parseYear(doc.year ?? doc.date),
        format: 'PDF',
        fileSizeBytes: undefined,
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
        downloadUrl: undefined,
        downloadUrlType: 'resolvable',
        license: doc.licenseurl || 'Public Domain / Open Access',
        description: desc,
        language: lang,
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
