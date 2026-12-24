import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { parseYear } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';
import { decodeXml, getAllTags, getRawTag, getTag } from './xmlUtils';

const CACHE_TTL_MS = 15 * 60 * 1000;

export function parseOapenAtom(xml: string): BookResult[] {
  const entries = getAllTags(xml, 'entry');
  const results: BookResult[] = [];

  for (const entry of entries) {
    const title = getTag(entry, 'title');
    const id = getTag(entry, 'id') || '';
    if (!title) continue;

    const handleMatch = id.match(/handle\/(20\.500\.\d+\/\d+)/i);
    const handle = handleMatch ? handleMatch[1] : undefined;

    const authorBlocks = getAllTags(entry, 'author');
    const authors = authorBlocks
      .map((b) => getTag(b, 'name'))
      .filter((n): n is string => Boolean(n));

    const rawSummary = getRawTag(entry, 'summary');
    const lines = rawSummary
      ? rawSummary
          .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
          .split(/\r?\n/)
          .map((l) => decodeXml(l))
          .filter(Boolean)
      : [];
    const description = lines.length >= 3 ? lines.slice(2).join(' ') : lines.join(' ') || undefined;
    const published = getTag(entry, 'published') || getTag(entry, 'dc:date');
    const sourceUrl = handle ? `https://library.oapen.org/handle/${handle}` : id;

    results.push({
      id: `oapen:${handle || title}`,
      title,
      authors,
      identifiers: {},
      publishedYear: parseYear(published),
      format: 'PDF',
      sourceId: 'oapen',
      sourceName: 'OAPEN Library',
      sourceUrl,
      downloadUrl: undefined,
      downloadUrlType: handle ? 'resolvable' : 'landing-page',
      license: 'Open Access (OAPEN)',
      description,
      alternateSources: []
    });
  }

  return results;
}

export function parseOapenXoai(xml: string): Partial<BookResult> {
  const urls = [...xml.matchAll(/<field name="url">([^<]+)<\/field>/gi)].map((m) =>
    decodeXml(m[1])
  );
  const sizes = [...xml.matchAll(/<field name="size">(\d+)<\/field>/gi)].map((m) => Number(m[1]));

  const pdfIdx = urls.findIndex((u) => u.toLowerCase().endsWith('.pdf'));
  const coverUrl = urls.find((u) => /\.(jpe?g|png|webp)$/i.test(u));

  if (pdfIdx >= 0) {
    const rawSize = sizes[pdfIdx];
    return {
      downloadUrl: urls[pdfIdx],
      downloadUrlType: 'direct-pdf',
      fileSizeBytes: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : undefined,
      coverUrl
    };
  }
  return { coverUrl, downloadUrlType: 'landing-page' };
}

export class OapenSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'oapen',
    name: 'OAPEN Library',
    description: 'Open-access academic books and monographs (metadata via OpenSearch, PDF bitstreams via OAI-PMH).',
    homepage: 'https://library.oapen.org',
    licenseSummary: 'Open Access',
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
    const url = `https://library.oapen.org/open-search/?${params.toString()}`;
    const xml = await this.http.getText(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal,
      headers: { Accept: 'application/atom+xml, application/xml, text/xml' }
    });
    return parseOapenAtom(xml).slice(0, options.maxResults);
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
      const oaiUrl = `https://library.oapen.org/oai/request?verb=GetRecord&metadataPrefix=xoai&identifier=oai:library.oapen.org:${handle}`;
      const xml = await this.http.getText(oaiUrl, { timeoutMs: 10000, signal });
      const parsed = parseOapenXoai(xml);
      const patch: Partial<BookResult> = {
        ...parsed,
        downloadUrl: parsed.downloadUrl || book.sourceUrl
      };
      this.cache.set(handle, { expiresAt: Date.now() + CACHE_TTL_MS, patch });
      return patch;
    } catch {
      return { downloadUrl: book.sourceUrl, downloadUrlType: 'landing-page' };
    }
  }
}
