import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { normalizeDoi, parseYear } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface UnpaywallResponse {
  doi?: string;
  title?: string;
  year?: number;
  is_oa?: boolean;
  z_authors?: Array<{ given?: string; family?: string }>;
  best_oa_location?: {
    url?: string;
    url_for_pdf?: string;
    url_for_landing_page?: string;
    license?: string;
    host_type?: string;
  } | null;
}

export class UnpaywallSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'unpaywall',
    name: 'Unpaywall',
    description: 'Finds legal open-access PDF versions for DOI queries (requires contact email in Settings).',
    homepage: 'https://unpaywall.org',
    licenseSummary: 'Open Access (per-work license)',
    defaultEnabled: true,
    supportsModes: ['all', 'identifier']
  };

  constructor(
    private readonly http: HttpClient,
    private readonly getEmail: () => string = () => ''
  ) {}

  skipReason(query: ParsedQuery): string | undefined {
    if (!query.doi) return 'DOI search only';
    if (!this.getEmail().trim()) return 'Add your email in Settings to enable Unpaywall';
    return undefined;
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const email = this.getEmail().trim();
    if (!query.doi || !email) return [];

    const url = `https://api.unpaywall.org/v2/${encodeURIComponent(query.doi)}?email=${encodeURIComponent(email)}`;
    const data = await this.http.getJson<UnpaywallResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    if (!data.is_oa || !data.best_oa_location) return [];
    const loc = data.best_oa_location;
    const downloadUrl = loc.url_for_pdf || loc.url;
    if (!downloadUrl) return [];

    const authors = (data.z_authors ?? [])
      .map((a) => [a.given, a.family].filter(Boolean).join(' ').trim())
      .filter(Boolean);

    return [
      {
        id: `unpaywall:${query.doi}`,
        title: data.title?.trim() || query.doi,
        authors,
        identifiers: { doi: normalizeDoi(data.doi || query.doi) },
        publishedYear: parseYear(data.year),
        format: 'PDF',
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: loc.url_for_landing_page || `https://doi.org/${query.doi}`,
        downloadUrl,
        downloadUrlType: loc.url_for_pdf ? 'direct-pdf' : 'landing-page',
        license: loc.license?.toUpperCase() || 'Open Access',
        alternateSources: []
      }
    ];
  }
}
