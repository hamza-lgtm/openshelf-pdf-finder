import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { normalizeDoi, parseYear, stripHtml } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface CoreWork {
  id: number | string;
  title?: string;
  abstract?: string;
  yearPublished?: number;
  doi?: string | null;
  downloadUrl?: string | null;
  sourceFulltextUrls?: string[];
  authors?: Array<{ name?: string }>;
  publisher?: string;
}

interface CoreResponse {
  results?: CoreWork[];
}

export class CoreSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'core',
    name: 'CORE',
    description: 'Global open-access aggregator indexing millions of academic books, monographs, and theses.',
    homepage: 'https://core.ac.uk',
    licenseSummary: 'Open Access',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'identifier']
  };

  constructor(
    private readonly http: HttpClient,
    private readonly getApiKey: () => string = () => ''
  ) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const q = query.doi
      ? `doi:"${query.doi}"`
      : `("${(query.titleHint || query.cleanQuery || query.trimmed).replace(/"/g, ' ')}") AND documentType:"book"`;

    const params = new URLSearchParams({
      q,
      limit: String(Math.min(Math.max(options.maxResults, 1), 15))
    });
    const headers: Record<string, string> = {};
    const apiKey = this.getApiKey().trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const url = `https://api.core.ac.uk/v3/search/works/?${params.toString()}`;
    const data = await this.http.getJson<CoreResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal,
      headers
    });

    const results: BookResult[] = [];
    for (const item of data.results ?? []) {
      if (!item.title) continue;
      const directUrl = item.downloadUrl && /^https?:\/\//i.test(item.downloadUrl)
        ? item.downloadUrl
        : undefined;
      const fallbackUrl = (item.sourceFulltextUrls ?? []).find((u) => /^https?:\/\//i.test(u));
      const targetUrl = directUrl || fallbackUrl;
      if (!targetUrl) continue;

      const authors = Array.from(
        new Set(
          (item.authors ?? [])
            .map((a) => a.name?.trim())
            .filter((n): n is string => Boolean(n))
        )
      );

      results.push({
        id: `core:${item.id}`,
        title: item.title.trim(),
        authors,
        identifiers: { doi: item.doi ? normalizeDoi(item.doi) : undefined },
        publishedYear: parseYear(item.yearPublished),
        format: 'PDF',
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: fallbackUrl || `https://core.ac.uk/works/${item.id}`,
        downloadUrl: targetUrl,
        downloadUrlType: directUrl ? 'direct-pdf' : 'landing-page',
        license: 'Open Access (CORE)',
        description: stripHtml(item.abstract) || (item.publisher ? `Publisher: ${item.publisher}` : undefined),
        alternateSources: []
      });
    }
    return results;
  }
}
