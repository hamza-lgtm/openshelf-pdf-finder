import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { normalizeDoi, parseYear, stripHtml } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface ZenodoFile {
  key?: string;
  size?: number;
  links?: {
    self?: string;
  };
}

interface ZenodoHit {
  id: number;
  doi?: string;
  doi_url?: string;
  links?: {
    html?: string;
    self_html?: string;
  };
  metadata?: {
    title?: string;
    publication_date?: string;
    description?: string;
    access_right?: string;
    language?: string;
    creators?: Array<{ name?: string }>;
    license?: { id?: string };
  };
  files?: ZenodoFile[];
}

interface ZenodoResponse {
  hits?: {
    hits?: ZenodoHit[];
  };
}

export class ZenodoSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'zenodo',
    name: 'Zenodo',
    description: 'CERN-operated open-access repository hosting scholarly books, textbooks, and monographs.',
    homepage: 'https://zenodo.org',
    licenseSummary: 'Open Access / Creative Commons',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn', 'identifier']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    let q = query.trimmed;
    if (query.detectedType === 'doi' && query.doi) {
      q = `doi:"${query.doi}"`;
    } else if (query.detectedType === 'isbn13' || query.detectedType === 'isbn10') {
      q = query.isbn13 || query.isbn10 || query.trimmed;
    } else if (query.mode === 'title') {
      q = `metadata.title:("${query.trimmed.replace(/"/g, ' ')}")`;
    } else if (query.mode === 'author') {
      q = `metadata.creators.name:("${query.trimmed.replace(/"/g, ' ')}")`;
    }

    const params = new URLSearchParams({
      q,
      type: 'publication',
      subtype: 'book',
      access_right: 'open',
      size: String(Math.min(Math.max(options.maxResults, 1), 25))
    });

    const url = `https://zenodo.org/api/records?${params.toString()}`;
    const data = await this.http.getJson<ZenodoResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    for (const hit of data.hits?.hits ?? []) {
      const meta = hit.metadata;
      if (!meta?.title || meta.access_right !== 'open') continue;

      const pdfFile = (hit.files ?? []).find(
        (f) => f.key?.toLowerCase().endsWith('.pdf') && f.links?.self
      );
      if (!pdfFile?.links?.self) continue;

      const doi = hit.doi ? normalizeDoi(hit.doi) : undefined;
      const authors = (meta.creators ?? [])
        .map((c) => c.name?.trim())
        .filter((n): n is string => Boolean(n));

      results.push({
        id: `zenodo:${hit.id}`,
        title: meta.title.trim(),
        authors,
        coverUrl: undefined,
        identifiers: { doi },
        publishedYear: parseYear(meta.publication_date),
        format: 'PDF',
        fileSizeBytes: typeof pdfFile.size === 'number' && pdfFile.size > 0 ? pdfFile.size : undefined,
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: hit.links?.self_html || hit.links?.html || hit.doi_url || `https://zenodo.org/records/${hit.id}`,
        downloadUrl: pdfFile.links.self,
        downloadUrlType: 'direct-pdf',
        license: meta.license?.id?.toUpperCase() || 'Open Access',
        description: stripHtml(meta.description),
        language: meta.language,
        alternateSources: []
      });
    }

    return results;
  }
}
