import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { normalizeDoi, parseYear } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

function decodeXml(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = xml.match(re);
  return m ? decodeXml(m[1]) : undefined;
}

function getAllTags(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1]);
  }
  return out;
}

export function parseArxivAtom(xml: string): BookResult[] {
  const entries = getAllTags(xml, 'entry');
  const results: BookResult[] = [];

  for (const entry of entries) {
    const rawId = getTag(entry, 'id');
    const title = getTag(entry, 'title');
    if (!rawId || !title) continue;

    // Extract canonical arXiv identifier (without version suffix)
    const idMatch = rawId.match(/arxiv\.org\/abs\/([^\s?#]+)/i);
    const fullId = idMatch ? idMatch[1] : rawId.split('/').pop() || rawId;
    const baseId = fullId.replace(/v\d+$/i, '');

    const authorBlocks = getAllTags(entry, 'author');
    const authors = authorBlocks
      .map((b) => getTag(b, 'name'))
      .filter((n): n is string => Boolean(n));

    const summary = getTag(entry, 'summary');
    const published = getTag(entry, 'published');
    const rawDoi = getTag(entry, 'arxiv:doi');
    const doi = rawDoi ? normalizeDoi(rawDoi) : undefined;

    results.push({
      id: `arxiv:${baseId}`,
      title,
      authors,
      coverUrl: undefined,
      identifiers: {
        arxivId: baseId,
        doi
      },
      publishedYear: parseYear(published),
      format: 'PDF',
      fileSizeBytes: undefined,
      sourceId: 'arxiv',
      sourceName: 'arXiv',
      sourceUrl: `https://arxiv.org/abs/${baseId}`,
      downloadUrl: `https://arxiv.org/pdf/${baseId}.pdf`,
      downloadUrlType: 'direct-pdf',
      license: 'arXiv Non-Exclusive / Open Access',
      description: summary,
      language: 'en',
      alternateSources: []
    });
  }

  return results;
}

export class ArxivSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'arxiv',
    name: 'arXiv',
    description: 'Open-access scholarly archive with monographs, lecture notes, and textbooks in math, physics, and CS.',
    homepage: 'https://arxiv.org',
    licenseSummary: 'Open Access (arXiv / CC)',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'identifier']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const params = new URLSearchParams({
      max_results: String(Math.min(Math.max(options.maxResults, 1), 25))
    });

    if (query.detectedType === 'arxiv' && query.arxivId) {
      params.set('id_list', query.arxivId);
    } else if (query.mode === 'title') {
      params.set('search_query', `ti:"${query.trimmed.replace(/"/g, ' ')}"`);
    } else if (query.mode === 'author') {
      params.set('search_query', `au:"${query.trimmed.replace(/"/g, ' ')}"`);
    } else {
      params.set('search_query', `all:${query.trimmed}`);
    }

    const url = `https://export.arxiv.org/api/query?${params.toString()}`;
    const xml = await this.http.getText(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal,
      headers: { Accept: 'application/atom+xml, application/xml, text/xml' }
    });

    return parseArxivAtom(xml).slice(0, options.maxResults);
  }
}
