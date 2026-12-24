import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

const SUBJECTS_URL =
  'https://raw.githubusercontent.com/EbookFoundation/free-programming-books/main/books/free-programming-books-subjects.md';
const LANGS_URL =
  'https://raw.githubusercontent.com/EbookFoundation/free-programming-books/main/books/free-programming-books-langs.md';

const CACHE_TTL_MS = 30 * 60 * 1000;
const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'by', 'with', 'from', 'as', 'at'
]);

const HEADING_RE = /^#{2,4}\s+(.+?)\s*$/;
const BULLET_LINK_RE = /^\s*\*\s+\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)(.*)$/;
const LICENSE_RE = /\((CC[^)]*|MIT|GPL[^)]*|GFDL|Apache[^)]*|Public Domain|OPL[^)]*)\)/i;

function isDirectPdfUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.pathname.toLowerCase().endsWith('.pdf');
  } catch {
    return url.toLowerCase().endsWith('.pdf');
  }
}

export function parseFreeProgrammingBooksMarkdown(md: string): BookResult[] {
  const lines = md.split(/\r?\n/);
  const results: BookResult[] = [];
  let currentCategory = 'Programming & Engineering';
  let idx = 0;

  for (const line of lines) {
    const hMatch = line.match(HEADING_RE);
    if (hMatch) {
      currentCategory = hMatch[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
      continue;
    }

    const bMatch = line.match(BULLET_LINK_RE);
    if (!bMatch) continue;

    const title = bMatch[1].trim();
    const url = bMatch[2].trim();
    const rest = bMatch[3] || '';

    const directPdf = isDirectPdfUrl(url);
    const mentionsPdf = /\(pdf\)/i.test(rest) || /\bpdf\b/i.test(rest);
    if (!directPdf && !mentionsPdf) continue;

    // Extract author string after " - " and before parenthetical tags
    let authors: string[] = [];
    const afterDash = rest.match(/^\s*[-–—]\s+(.+)$/);
    if (afterDash) {
      const cleaned = afterDash[1]
        .replace(/\([^)]*\)/g, '')
        .replace(/\*[^*]*\*/g, '')
        .trim();
      if (cleaned) {
        authors = cleaned
          .split(/,\s*|\s+&\s+|\s+and\s+/i)
          .map((a) => a.trim())
          .filter((a) => a.length >= 2 && a.length <= 60);
      }
    }

    const licMatch = rest.match(LICENSE_RE);
    const license = licMatch ? licMatch[1].trim() : 'Free / Open Access';

    results.push({
      id: `fpb:${idx++}:${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`,
      title,
      authors,
      identifiers: {},
      format: 'PDF',
      sourceId: 'free-programming-books',
      sourceName: 'Free Programming Books',
      sourceUrl: url,
      downloadUrl: url,
      downloadUrlType: directPdf ? 'direct-pdf' : 'landing-page',
      license,
      description: `Category: ${currentCategory}. Curated open-access/free edition listed by Ebook Foundation.`,
      language: 'en',
      alternateSources: []
    });
  }

  return results;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

export class FreeProgrammingBooksSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'free-programming-books',
    name: 'Free Programming Books',
    description: 'Curated Ebook Foundation catalog of free software engineering, AI, systems, and computer science books.',
    homepage: 'https://github.com/EbookFoundation/free-programming-books',
    licenseSummary: 'CC / Open Access / Free Author Editions',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  private cache: { expiresAt: number; books: BookResult[] } | null = null;

  constructor(private readonly http: HttpClient) {}

  private async loadCatalog(signal?: AbortSignal, timeoutMs?: number): Promise<BookResult[]> {
    if (this.cache && this.cache.expiresAt > Date.now()) {
      return this.cache.books;
    }

    const [subjectsMd, langsMd] = await Promise.all([
      this.http.getText(SUBJECTS_URL, { timeoutMs: timeoutMs ?? 12000, signal }),
      this.http.getText(LANGS_URL, { timeoutMs: timeoutMs ?? 12000, signal })
    ]);

    const seenUrls = new Set<string>();
    const combined: BookResult[] = [];
    for (const book of [
      ...parseFreeProgrammingBooksMarkdown(subjectsMd),
      ...parseFreeProgrammingBooksMarkdown(langsMd)
    ]) {
      const key = book.sourceUrl.toLowerCase();
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      combined.push(book);
    }

    this.cache = { expiresAt: Date.now() + CACHE_TTL_MS, books: combined };
    return combined;
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const catalog = await this.loadCatalog(options.signal, options.timeoutMs);
    const effective = query.titleHint && query.mode === 'all' ? query.titleHint : query.cleanQuery || query.trimmed;
    const tokens = tokenize(effective);
    if (tokens.length === 0) return [];

    const scored: Array<{ book: BookResult; score: number }> = [];
    for (const book of catalog) {
      const hay =
        query.mode === 'title'
          ? book.title.toLowerCase()
          : query.mode === 'author'
            ? book.authors.join(' ').toLowerCase()
            : `${book.title} ${book.authors.join(' ')} ${book.description ?? ''}`.toLowerCase();

      const matched = tokens.filter((t) => hay.includes(t)).length;
      if (matched === 0) continue;

      // For multi-word queries require strong coverage so generic words don't flood results.
      const minRequired = tokens.length <= 2 ? tokens.length : Math.ceil(tokens.length * 0.6);
      if (matched < minRequired) continue;

      let score = matched * 10;
      if (book.downloadUrlType === 'direct-pdf') score += 5;
      if (book.title.toLowerCase().includes(effective.toLowerCase())) score += 20;
      scored.push({ book, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, options.maxResults).map((s) => s.book);
  }
}
