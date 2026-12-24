import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { parseYear, stripHtml } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface WikisourceHit {
  pageid: number;
  title: string;
  snippet?: string;
  timestamp?: string;
}

interface WikisourceResponse {
  query?: {
    search?: WikisourceHit[];
  };
}

export class WikisourceSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'wikisource',
    name: 'Wikisource',
    description: 'Free public-domain and CC-licensed digital library with browser-based PDF/EPUB export.',
    homepage: 'https://en.wikisource.org',
    licenseSummary: 'Public Domain / CC-BY-SA',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const q = query.titleHint || query.cleanQuery || query.trimmed;
    const params = new URLSearchParams({
      action: 'query',
      list: 'search',
      srsearch: q,
      srnamespace: '0',
      srlimit: String(Math.min(Math.max(options.maxResults, 1), 20)),
      format: 'json'
    });
    const url = `https://en.wikisource.org/w/api.php?${params.toString()}`;
    const data = await this.http.getJson<WikisourceResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    for (const hit of data.query?.search ?? []) {
      if (!hit.title) continue;
      const slug = encodeURIComponent(hit.title.replace(/ /g, '_'));
      const sourceUrl = `https://en.wikisource.org/wiki/${slug}`;
      results.push({
        id: `wikisource:${hit.pageid}`,
        title: hit.title.trim(),
        authors: [],
        identifiers: {},
        publishedYear: parseYear(hit.title) ?? parseYear(hit.timestamp),
        format: 'PDF',
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl,
        downloadUrl: sourceUrl,
        downloadUrlType: 'landing-page',
        license: 'Public Domain / CC-BY-SA',
        description: stripHtml(hit.snippet) || 'Public-domain or open-licensed work on Wikisource (export to PDF from the page toolbar).',
        language: 'en',
        alternateSources: []
      });
    }
    return results;
  }
}
