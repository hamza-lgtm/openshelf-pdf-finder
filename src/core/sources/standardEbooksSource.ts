import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { stripHtml } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

export function parseStandardEbooksHtml(html: string): BookResult[] {
  const results: BookResult[] = [];
  const itemRe = /<li[^>]*typeof="schema:Book"[^>]*about="(\/ebooks\/([^/"]+)\/([^/"]+))"[^>]*>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;

  while ((m = itemRe.exec(html)) !== null) {
    const bookPath = m[1];
    const authorSlug = m[2];
    const bookSlug = m[3];
    const block = m[4];

    const titleMatch = block.match(/<a[^>]*href="[^"]*"[^>]*property="schema:url"[^>]*>[\s\S]*?<span[^>]*property="schema:name"[^>]*>([\s\S]*?)<\/span>/i);
    const title = stripHtml(titleMatch?.[1]);
    if (!title) continue;

    const authorMatch = block.match(/class="author"[^>]*>([\s\S]*?)<\/p>/i);
    const authors: string[] = [];
    if (authorMatch) {
      for (const am of authorMatch[1].matchAll(/<span[^>]*property="schema:name"[^>]*>([\s\S]*?)<\/span>/gi)) {
        const name = stripHtml(am[1]);
        if (name) authors.push(name);
      }
    }

    const imgMatch = block.match(/<img[^>]*src="(\/images\/covers\/[^"]+)"/i);
    const coverUrl = imgMatch ? `https://standardebooks.org${imgMatch[1]}` : undefined;

    results.push({
      id: `std-ebooks:${authorSlug}/${bookSlug}`,
      title,
      authors,
      coverUrl,
      identifiers: {},
      format: 'EPUB',
      sourceId: 'standard-ebooks',
      sourceName: 'Standard Ebooks',
      sourceUrl: `https://standardebooks.org${bookPath}`,
      downloadUrl: `https://standardebooks.org${bookPath}/downloads/${authorSlug}_${bookSlug}.epub`,
      downloadUrlType: 'direct-pdf',
      license: 'Public Domain (CC0 Production)',
      description: 'Carefully typeset, proofread public-domain edition from Standard Ebooks (direct EPUB).',
      language: 'en',
      alternateSources: []
    });
  }

  return results;
}

export class StandardEbooksSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'standard-ebooks',
    name: 'Standard Ebooks',
    description: 'Meticulously formatted, proofread public-domain literature editions (EPUB).',
    homepage: 'https://standardebooks.org',
    licenseSummary: 'Public Domain / CC0',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const q = query.titleHint || query.cleanQuery || query.trimmed;
    const perPage = Math.min(Math.max(options.maxResults, 1), 24);
    const url = `https://standardebooks.org/ebooks?query=${encodeURIComponent(q)}&per-page=${perPage}`;
    const html = await this.http.getText(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal,
      headers: { Accept: 'text/html, application/xhtml+xml' }
    });
    return parseStandardEbooksHtml(html).slice(0, options.maxResults);
  }
}
