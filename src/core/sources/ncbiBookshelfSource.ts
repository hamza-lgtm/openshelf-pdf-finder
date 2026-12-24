import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { parseYear, stripHtml } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';
import { decodeXml, getTag } from './xmlUtils';

interface NcbiEsearchResponse {
  esearchresult?: {
    idlist?: string[];
  };
}

interface NcbiSummaryRecord {
  uid?: string;
  title?: string;
  pubdate?: string;
  accessionid?: string;
  bookinfo?: string;
}

interface NcbiEsummaryResponse {
  result?: Record<string, NcbiSummaryRecord | string[]>;
}

export class NcbiBookshelfSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'ncbi-bookshelf',
    name: 'NCBI Bookshelf',
    description: 'Free biomedical, healthcare, and life-sciences books hosted by NIH / National Library of Medicine.',
    homepage: 'https://www.ncbi.nlm.nih.gov/books/',
    licenseSummary: 'Free Access (NIH / NLM)',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const q = query.titleHint || query.cleanQuery || query.trimmed;
    const retmax = Math.min(Math.max(options.maxResults, 1), 10);
    const searchParams = new URLSearchParams({
      db: 'books',
      term: `${q} AND "book"[resourcetype]`,
      retmode: 'json',
      retmax: String(retmax)
    });
    const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${searchParams.toString()}`;
    const searchData = await this.http.getJson<NcbiEsearchResponse>(searchUrl, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const ids = searchData.esearchresult?.idlist ?? [];
    if (ids.length === 0) return [];

    const summaryParams = new URLSearchParams({
      db: 'books',
      id: ids.join(','),
      retmode: 'json'
    });
    const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?${summaryParams.toString()}`;
    const summaryData = await this.http.getJson<NcbiEsummaryResponse>(summaryUrl, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    for (const id of ids) {
      const rec = summaryData.result?.[id];
      if (!rec || Array.isArray(rec)) continue;
      const accession = rec.accessionid?.split('/')[0]?.trim();
      if (!accession) continue;

      const xmlInfo = rec.bookinfo ? decodeXml(rec.bookinfo.replace(/&amp;/g, '&')) : '';
      const rawXml = rec.bookinfo || '';
      const title =
        getTag(rawXml, 'Title')?.replace(/\.$/, '') ||
        stripHtml(rec.title) ||
        accession;
      const contributorsRaw = getTag(rawXml, 'Contributors') || '';
      const authors = contributorsRaw
        ? contributorsRaw
            .split(/;\s*|,\s*/)
            .map((a) => a.trim().replace(/\.$/, ''))
            .filter((a) => a.length >= 2 && a.length <= 60)
        : [];
      const pubStmt = getTag(rawXml, 'PublicationStatement');
      const sourceUrl = `https://www.ncbi.nlm.nih.gov/books/${encodeURIComponent(accession)}/`;

      results.push({
        id: `ncbi:${accession}`,
        title,
        authors,
        identifiers: {},
        publishedYear: parseYear(rec.pubdate || xmlInfo),
        format: 'PDF',
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl,
        downloadUrl: sourceUrl,
        downloadUrlType: 'landing-page',
        license: 'Free Access (NIH / NLM)',
        description: pubStmt
          ? `${pubStmt} Free online access and chapter PDFs via NCBI Bookshelf.`
          : 'Free biomedical book hosted on NCBI Bookshelf.',
        language: 'en',
        alternateSources: []
      });
    }

    return results;
  }
}
