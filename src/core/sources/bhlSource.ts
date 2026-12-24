import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { parseYear } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface BhlItem {
  TitleID?: number;
  PartID?: number;
  Title?: string;
  Date?: string;
  TitleUrl?: string;
  PartUrl?: string;
  Authors?: Array<{ Name?: string }>;
}

interface BhlResponse {
  Result?: BhlItem[];
}

export class BhlSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'bhl',
    name: 'Biodiversity Heritage Library',
    description: 'Public-domain natural history, botany, and science books (requires free BHL API key in Settings).',
    homepage: 'https://www.biodiversitylibrary.org',
    licenseSummary: 'Public Domain / Open Access',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  constructor(
    private readonly http: HttpClient,
    private readonly getApiKey: () => string = () => ''
  ) {}

  skipReason(): string | undefined {
    if (!this.getApiKey().trim()) return 'Add a free BHL API key in Settings';
    return undefined;
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const key = this.getApiKey().trim();
    if (!key) return [];

    const q = query.titleHint || query.cleanQuery || query.trimmed;
    const params = new URLSearchParams({
      op: 'PublicationSearch',
      searchterm: q,
      format: 'json',
      apikey: key
    });
    const url = `https://www.biodiversitylibrary.org/api3?${params.toString()}`;
    const data = await this.http.getJson<BhlResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    for (const item of data.Result ?? []) {
      const pageUrl = item.TitleUrl || item.PartUrl;
      if (!item.Title || !pageUrl) continue;
      results.push({
        id: `bhl:${item.TitleID || item.PartID || item.Title}`,
        title: item.Title.trim(),
        authors: (item.Authors ?? [])
          .map((a) => a.Name?.trim())
          .filter((n): n is string => Boolean(n)),
        identifiers: {},
        publishedYear: parseYear(item.Date),
        format: 'PDF',
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: pageUrl,
        downloadUrl: pageUrl,
        downloadUrlType: 'landing-page',
        license: 'Public Domain / Open Access (BHL)',
        alternateSources: []
      });
      if (results.length >= options.maxResults) break;
    }
    return results;
  }
}
