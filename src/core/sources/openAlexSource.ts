import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { normalizeDoi, parseYear } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface OpenAlexLocation {
  is_oa?: boolean;
  landing_page_url?: string | null;
  pdf_url?: string | null;
  license?: string | null;
  source?: {
    display_name?: string | null;
  } | null;
}

interface OpenAlexWork {
  id: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  language?: string | null;
  authorships?: Array<{ author?: { display_name?: string | null } | null }>;
  open_access?: {
    is_oa?: boolean;
    oa_url?: string | null;
  };
  best_oa_location?: OpenAlexLocation | null;
  locations?: OpenAlexLocation[];
  abstract_inverted_index?: Record<string, number[]> | null;
}

interface OpenAlexResponse {
  results?: OpenAlexWork[];
}

function reconstructAbstract(inverted?: Record<string, number[]> | null): string | undefined {
  if (!inverted) return undefined;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(inverted)) {
    for (const pos of positions) {
      if (pos >= 0 && pos < 500) {
        words[pos] = word;
      }
    }
  }
  const text = words.filter(Boolean).join(' ').trim();
  return text || undefined;
}

function mapWorkToResult(work: OpenAlexWork, sourceId: string, sourceName: string): BookResult | null {
  if (!work.title || !work.open_access?.is_oa) return null;

  const pdfLocation =
    (work.best_oa_location?.pdf_url ? work.best_oa_location : undefined) ||
    (work.locations ?? []).find((l) => l.is_oa && l.pdf_url);

  const pdfUrl = pdfLocation?.pdf_url || undefined;
  if (!pdfUrl || !/^https?:\/\//i.test(pdfUrl)) return null;

  const doi = work.doi ? normalizeDoi(work.doi) : undefined;
  const authors = (work.authorships ?? [])
    .map((a) => a.author?.display_name?.trim())
    .filter((n): n is string => Boolean(n));

  const workId = work.id.split('/').pop() || work.id;
  const repoName = pdfLocation?.source?.display_name?.trim();
  const license = pdfLocation?.license?.toUpperCase() || 'Open Access';

  return {
    id: `openalex:${workId}`,
    title: work.title.trim(),
    authors,
    coverUrl: undefined,
    identifiers: { doi },
    publishedYear: parseYear(work.publication_year),
    format: 'PDF',
    fileSizeBytes: undefined,
    sourceId,
    sourceName: repoName ? `${sourceName} (${repoName})` : sourceName,
    sourceUrl: pdfLocation?.landing_page_url || work.doi || work.id,
    downloadUrl: pdfUrl,
    downloadUrlType: 'direct-pdf',
    license,
    description: reconstructAbstract(work.abstract_inverted_index),
    language: work.language || undefined,
    alternateSources: []
  };
}

export class OpenAlexSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'openalex',
    name: 'OpenAlex',
    description: 'Open scholarly index aggregating open-access books from DOAB, OAPEN, MIT Press, Zenodo, and universities.',
    homepage: 'https://openalex.org',
    licenseSummary: 'Open Access (per-book license)',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'identifier']
  };

  constructor(
    private readonly http: HttpClient,
    private readonly getApiKey: () => string = () => ''
  ) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const apiKey = this.getApiKey().trim();

    if (query.detectedType === 'doi' && query.doi) {
      const params = new URLSearchParams();
      if (apiKey) params.set('api_key', apiKey);
      const suffix = params.toString() ? `?${params.toString()}` : '';
      const url = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(query.doi)}${suffix}`;
      try {
        const work = await this.http.getJson<OpenAlexWork>(url, {
          timeoutMs: options.timeoutMs ?? 12000,
          signal: options.signal
        });
        const mapped = mapWorkToResult(work, this.descriptor.id, this.descriptor.name);
        return mapped ? [mapped] : [];
      } catch {
        return [];
      }
    }

    // Fetch slightly more because some OA books only have landing pages without direct pdf_url.
    const perPage = Math.min(Math.max(options.maxResults * 2, 10), 40);
    const params = new URLSearchParams({
      filter: 'type:book,open_access.is_oa:true',
      'per-page': String(perPage)
    });

    if (query.mode === 'title') {
      params.set('filter', `type:book,open_access.is_oa:true,title.search:${query.trimmed}`);
    } else {
      params.set('search', query.trimmed);
    }

    if (apiKey) {
      params.set('api_key', apiKey);
    }

    const url = `https://api.openalex.org/works?${params.toString()}`;
    const data = await this.http.getJson<OpenAlexResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    const authorSurname = query.mode === 'author'
      ? query.trimmed.toLowerCase().split(/\s+/).filter(Boolean).pop()
      : undefined;

    for (const work of data.results ?? []) {
      const mapped = mapWorkToResult(work, this.descriptor.id, this.descriptor.name);
      if (!mapped) continue;
      if (authorSurname) {
        const authorsHay = mapped.authors.join(' ').toLowerCase();
        if (!authorsHay.includes(authorSurname)) continue;
      }
      results.push(mapped);
      if (results.length >= options.maxResults) break;
    }
    return results;
  }
}
