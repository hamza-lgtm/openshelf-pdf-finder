import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { parseYear } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';
import { decodeXml, getAllTags, getRawTag, getTag } from './xmlUtils';

interface DoabCheckLink {
  url?: string;
  return_code?: number;
  content_type?: string;
}

interface DoabCheckResponse {
  status?: string;
  links?: DoabCheckLink[];
}

const CACHE_TTL_MS = 15 * 60 * 1000;

export function parseDoabAtom(xml: string): BookResult[] {
  const entries = getAllTags(xml, 'entry');
  const results: BookResult[] = [];

  for (const entry of entries) {
    const title = getTag(entry, 'title');
    const id = getTag(entry, 'id') || '';
    if (!title || title.toLowerCase() === 'untitled') continue;

    const handleMatch = id.match(/handle\/(20\.500\.\d+\/\d+)/i);
    const handle = handleMatch ? handleMatch[1] : undefined;
    const rawSummary = getRawTag(entry, 'summary');
    const summaryLines = rawSummary
      ? rawSummary
          .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
          .split(/\r?\n/)
          .map((l) => decodeXml(l))
          .filter(Boolean)
      : [];

    const authorBlock = getRawTag(entry, 'author');
    let authors: string[] = [];
    const authorName = authorBlock ? getTag(authorBlock, 'name') : undefined;
    if (authorName) {
      authors = [authorName];
    } else if (summaryLines.length >= 2 && summaryLines[1].length < 180) {
      // DOAB Atom feeds often place authors on line 2 of <summary> when <author><name/> is empty.
      const candidate = summaryLines[1];
      if (!/^this\s+(open\s+access\s+)?book\b/i.test(candidate)) {
        authors = candidate
          .split(/;\s*/)
          .map((a) => a.trim())
          .filter((a) => a.length >= 2 && a.length <= 80);
      }
    }

    const description =
      summaryLines.length >= 3
        ? summaryLines.slice(2).join(' ')
        : summaryLines.length >= 1
          ? summaryLines.join(' ')
          : undefined;

    const published = getTag(entry, 'published') || getTag(entry, 'dc:date');
    const sourceUrl = handle ? `https://directory.doabooks.org/handle/${handle}` : id;

    results.push({
      id: `doab:${handle || title}`,
      title,
      authors,
      identifiers: {},
      publishedYear: parseYear(published),
      format: 'PDF',
      sourceId: 'doab',
      sourceName: 'DOAB',
      sourceUrl,
      downloadUrl: undefined,
      downloadUrlType: handle ? 'resolvable' : 'landing-page',
      license: 'Open Access (DOAB)',
      description,
      alternateSources: []
    });
  }

  return results;
}

export class DoabSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'doab',
    name: 'DOAB',
    description: 'Directory of Open Access Books — peer-reviewed open-access scholarly monographs (PDF links via doab-check).',
    homepage: 'https://directory.doabooks.org',
    licenseSummary: 'Open Access (Peer-Reviewed)',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn']
  };

  private readonly cache = new Map<string, { expiresAt: number; patch: Partial<BookResult> }>();

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const q = query.isbn13 || query.isbn10 || query.titleHint || query.cleanQuery || query.trimmed;
    const params = new URLSearchParams({
      query: q,
      rpp: String(Math.min(Math.max(options.maxResults, 1), 20)),
      format: 'atom'
    });
    const url = `https://directory.doabooks.org/open-search/?${params.toString()}`;
    const xml = await this.http.getText(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal,
      headers: { Accept: 'application/atom+xml, application/xml, text/xml' }
    });
    return parseDoabAtom(xml).slice(0, options.maxResults);
  }

  async resolveDownload(book: BookResult, signal?: AbortSignal): Promise<Partial<BookResult>> {
    const handleMatch = book.sourceUrl.match(/handle\/(20\.500\.\d+\/\d+)/i);
    if (!handleMatch) {
      return { downloadUrl: book.sourceUrl, downloadUrlType: 'landing-page' };
    }
    const handle = handleMatch[1];
    const cached = this.cache.get(handle);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.patch;
    }

    try {
      const checkUrl = `https://doab-check.ebookfoundation.org/api/doab/${handle}`;
      const data = await this.http.getJson<DoabCheckResponse>(checkUrl, {
        timeoutMs: 8000,
        signal
      });
      const links = data.links ?? [];
      const pdfLink = links.find(
        (l) =>
          l.url &&
          (l.content_type?.toLowerCase().includes('pdf') || l.url.toLowerCase().includes('.pdf'))
      );
      const patch: Partial<BookResult> = pdfLink?.url
        ? { downloadUrl: pdfLink.url, downloadUrlType: 'direct-pdf' }
        : { downloadUrl: links[0]?.url || book.sourceUrl, downloadUrlType: 'landing-page' };

      this.cache.set(handle, { expiresAt: Date.now() + CACHE_TTL_MS, patch });
      return patch;
    } catch {
      return { downloadUrl: book.sourceUrl, downloadUrlType: 'landing-page' };
    }
  }
}
