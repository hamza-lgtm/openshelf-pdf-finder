import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import {
  isbn10To13,
  isbn13To10,
  normalizeIsbn,
  parseYear
} from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface HathiRecord {
  recordURL?: string;
  titles?: string[];
  isbns?: string[];
  oclcs?: string[];
  lccns?: string[];
  publishDates?: string[];
}

interface HathiItem {
  fromRecord?: string;
  htid?: string;
  itemURL?: string;
  rightsCode?: string;
  usRightsString?: string;
  orig?: string;
}

interface HathiResponse {
  records?: Record<string, HathiRecord>;
  items?: HathiItem[];
}

function resolveHathiIdentifier(query: ParsedQuery): { type: 'isbn' | 'oclc' | 'lccn'; value: string } | null {
  if (query.isbn13) return { type: 'isbn', value: query.isbn13 };
  if (query.isbn10) return { type: 'isbn', value: query.isbn10 };
  const oclcMatch = query.trimmed.match(/^oclc:\s*(\d+)$/i);
  if (oclcMatch) return { type: 'oclc', value: oclcMatch[1] };
  const lccnMatch = query.trimmed.match(/^lccn:\s*([a-z0-9-]+)$/i);
  if (lccnMatch) return { type: 'lccn', value: lccnMatch[1] };
  return null;
}

function isPublicFullView(item: HathiItem): boolean {
  if (item.usRightsString?.toLowerCase() === 'full view') return true;
  const code = item.rightsCode?.toLowerCase() || '';
  return code === 'pd' || code === 'pdus' || code.startsWith('cc-');
}

export class HathiTrustSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'hathitrust',
    name: 'HathiTrust',
    description: 'Massive digital library of full-view public-domain scans. Lookup by ISBN, oclc:ID, or lccn:ID.',
    homepage: 'https://www.hathitrust.org',
    licenseSummary: 'Public Domain (Full View)',
    defaultEnabled: true,
    supportsModes: ['all', 'isbn', 'identifier']
  };

  constructor(private readonly http: HttpClient) {}

  skipReason(query: ParsedQuery): string | undefined {
    if (!resolveHathiIdentifier(query)) {
      return 'Identifier search only (ISBN, oclc:ID, or lccn:ID)';
    }
    return undefined;
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const id = resolveHathiIdentifier(query);
    if (!id) return [];

    const url = `https://catalog.hathitrust.org/api/volumes/brief/${id.type}/${encodeURIComponent(id.value)}.json`;
    const data = await this.http.getJson<HathiResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const records = data.records ?? {};
    const items = (data.items ?? []).filter(isPublicFullView);
    const results: BookResult[] = [];

    for (const item of items) {
      if (!item.itemURL || !item.htid) continue;
      const rec = item.fromRecord ? records[item.fromRecord] : Object.values(records)[0];
      const title = rec?.titles?.[0]?.trim() || item.htid;

      let isbn13: string | undefined;
      let isbn10: string | undefined;
      for (const raw of rec?.isbns ?? []) {
        const clean = normalizeIsbn(raw);
        if (!isbn13 && clean.length === 13) isbn13 = clean;
        if (!isbn10 && clean.length === 10) isbn10 = clean;
      }
      if (!isbn13 && isbn10) isbn13 = isbn10To13(isbn10);
      if (!isbn10 && isbn13) isbn10 = isbn13To10(isbn13);

      results.push({
        id: `hathi:${item.htid}`,
        title,
        authors: item.orig ? [item.orig] : [],
        isbn10,
        isbn13,
        identifiers: {
          oclc: rec?.oclcs?.[0],
          lccn: rec?.lccns?.[0]
        },
        publishedYear: parseYear(rec?.publishDates?.[0]),
        format: 'PDF',
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: rec?.recordURL || item.itemURL,
        downloadUrl: item.itemURL,
        downloadUrlType: 'landing-page',
        license: 'Public Domain (Full View)',
        description: 'Full-view public-domain volume available to read and export on HathiTrust.',
        alternateSources: []
      });
      if (results.length >= options.maxResults) break;
    }

    return results;
  }
}
