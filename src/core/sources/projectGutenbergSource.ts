import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';
import { getAllTags, getTag } from './xmlUtils';

export function parseGutenbergOpds(xml: string): BookResult[] {
  const entries = getAllTags(xml, 'entry');
  const results: BookResult[] = [];

  for (const entry of entries) {
    const title = getTag(entry, 'title');
    const id = getTag(entry, 'id') || '';
    const bookIdMatch = id.match(/\/ebooks\/(\d+)/i);
    if (!title || !bookIdMatch) continue;

    const bookId = bookIdMatch[1];
    const rawAuthor = getTag(entry, 'content');
    const authors = rawAuthor
      ? rawAuthor
          .split(/\s*;\s*|\s*,\s*(?=[A-Z][a-z]+ [A-Z])/)
          .map((a) => a.trim())
          .filter((a) => a.length >= 2 && a.length <= 80 && !/downloads$/i.test(a))
      : [];

    results.push({
      id: `gutenberg:${bookId}`,
      title,
      authors,
      coverUrl: `https://www.gutenberg.org/cache/epub/${bookId}/pg${bookId}.cover.medium.jpg`,
      identifiers: {},
      format: 'EPUB',
      sourceId: 'project-gutenberg',
      sourceName: 'Project Gutenberg',
      sourceUrl: `https://www.gutenberg.org/ebooks/${bookId}`,
      downloadUrl: `https://www.gutenberg.org/ebooks/${bookId}.epub.images`,
      downloadUrlType: 'direct-pdf',
      license: 'Public Domain',
      description: 'Public-domain ebook from Project Gutenberg (direct EPUB download with images).',
      alternateSources: []
    });
  }

  return results;
}

export class ProjectGutenbergSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'project-gutenberg',
    name: 'Project Gutenberg',
    description: 'Over 70,000 public-domain classics served via the official Project Gutenberg OPDS feed (EPUB).',
    homepage: 'https://www.gutenberg.org',
    licenseSummary: 'Public Domain',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const q = query.titleHint || query.cleanQuery || query.trimmed;
    const url = `https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(q)}`;
    const xml = await this.http.getText(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal,
      headers: { Accept: 'application/atom+xml, application/xml, text/xml' }
    });
    return parseGutenbergOpds(xml).slice(0, options.maxResults);
  }
}
