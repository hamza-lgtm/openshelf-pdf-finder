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

interface OtlFormat {
  type?: string;
  url?: string;
}

interface OtlContributor {
  first_name?: string;
  last_name?: string;
  name?: string;
}

interface OtlTextbook {
  id: number;
  title?: string;
  copyright_year?: number | string;
  isbn10?: string | null;
  isbn13?: string | null;
  license?: string | null;
  language?: string | null;
  description?: string | null;
  contributors?: OtlContributor[];
  formats?: OtlFormat[];
  url?: string;
}

interface OtlResponse {
  data?: OtlTextbook[];
}

function isLikelyDirectPdf(url: string): boolean {
  try {
    const u = new URL(url);
    return u.pathname.toLowerCase().endsWith('.pdf') || u.search.toLowerCase().includes('format=pdf');
  } catch {
    return url.toLowerCase().includes('.pdf');
  }
}

export class OpenTextbookLibrarySource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'open-textbook-library',
    name: 'Open Textbook Library',
    description: 'Curated open-licensed academic textbooks maintained by the University of Minnesota.',
    homepage: 'https://open.umn.edu/opentextbooks',
    licenseSummary: 'Open License / Creative Commons',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const term =
      query.isbn13 ||
      query.isbn10 ||
      query.titleHint ||
      query.cleanQuery ||
      query.trimmed;
    const params = new URLSearchParams({ q: term });
    params.append('formats[]', 'PDF');
    const url = `https://open.umn.edu/opentextbooks/textbooks.json?${params.toString()}`;
    const data = await this.http.getJson<OtlResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const isIsbn = Boolean(query.isbn13 || query.isbn10 || query.mode === 'isbn');
    const stopwords = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'by', 'with', 'from']);
    const queryTokens = term
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !stopwords.has(t));

    const results: BookResult[] = [];
    for (const item of data.data ?? []) {
      const pdfFormat = (item.formats ?? []).find(
        (f) => f.type?.toLowerCase() === 'pdf' && f.url && /^https?:\/\//i.test(f.url)
      );
      if (!pdfFormat?.url || !item.title) continue;

      const authors = (item.contributors ?? [])
        .map((c) => c.name?.trim() || [c.first_name, c.last_name].filter(Boolean).join(' ').trim())
        .filter(Boolean);

      if (!isIsbn && queryTokens.length > 0) {
        const hay = `${item.title} ${authors.join(' ')} ${item.description ?? ''}`.toLowerCase();
        const hasMatch = queryTokens.some((t) => hay.includes(t));
        if (!hasMatch) continue;
      }

      const clean13 = item.isbn13 ? normalizeIsbn(item.isbn13) : undefined;
      const clean10 = item.isbn10 ? normalizeIsbn(item.isbn10) : undefined;
      const isbn13 = clean13 && isValidIsbn13(clean13) ? clean13 : clean10 && isValidIsbn10(clean10) ? isbn10To13(clean10) : undefined;
      const isbn10 = clean10 && isValidIsbn10(clean10) ? clean10 : isbn13 ? isbn13To10(isbn13) : undefined;

      const direct = isLikelyDirectPdf(pdfFormat.url);

      results.push({
        id: `otl:${item.id}`,
        title: item.title.trim(),
        authors,
        coverUrl: undefined,
        isbn10,
        isbn13,
        identifiers: {},
        publishedYear: parseYear(item.copyright_year),
        format: 'PDF',
        fileSizeBytes: undefined,
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: item.url || pdfFormat.url,
        downloadUrl: pdfFormat.url,
        downloadUrlType: direct ? 'direct-pdf' : 'landing-page',
        license: item.license || 'Open License',
        description: stripHtml(item.description ?? undefined),
        language: item.language || undefined,
        alternateSources: []
      });

      if (results.length >= options.maxResults) break;
    }

    return results;
  }
}
