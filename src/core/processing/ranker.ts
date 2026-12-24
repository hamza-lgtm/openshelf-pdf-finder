import { BookResult, ParsedQuery } from '../../shared/types';

const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'by', 'with', 'from', 'as', 'at'
]);

const GENERIC_BOOK_WORDS = new Set([
  'guide', 'book', 'handbook', 'edition', 'pdf', 'hands', 'introduction'
]);

function tokenize(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

export function filterRelevantBooks(books: BookResult[], query: ParsedQuery): BookResult[] {
  // Never filter exact identifier searches.
  if (query.detectedType !== 'text') return books;

  const targetText =
    query.titleHint && query.mode === 'all'
      ? query.titleHint
      : query.cleanQuery || query.trimmed;

  const allTokens = tokenize(targetText);
  if (allTokens.length === 0) return books;

  const nonGeneric = allTokens.filter((t) => !GENERIC_BOOK_WORDS.has(t));
  const coreTokens = nonGeneric.length > 0 ? nonGeneric : allTokens;

  if (query.mode === 'author') {
    const authorTokens = tokenize(query.trimmed);
    const surname = authorTokens[authorTokens.length - 1];
    return books.filter((b) => {
      const authorsHay = b.authors.join(' ').toLowerCase();
      return authorTokens.some((t) => authorsHay.includes(t)) && (!surname || authorsHay.includes(surname));
    });
  }

  const minMatches = Math.min(2, coreTokens.length);
  return books.filter((book) => {
    // Trust exact title/author/description match; limit author blob check so 500-author papers can't match on noise.
    const authorSample = book.authors.slice(0, 10).join(' ');
    const hay = `${book.title} ${authorSample} ${book.description ?? ''}`
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    const matches = coreTokens.filter((t) => hay.includes(t)).length;
    return matches >= minMatches;
  });
}

export function scoreBook(book: BookResult, query: ParsedQuery): number {
  let score = 0;

  // Exact identifier matches receive top priority
  if (query.isbn13 && book.isbn13 === query.isbn13) score += 200;
  if (query.isbn10 && book.isbn10 === query.isbn10) score += 200;
  if (query.doi && book.identifiers.doi?.toLowerCase() === query.doi.toLowerCase()) score += 200;
  if (query.arxivId && book.identifiers.arxivId?.toLowerCase() === query.arxivId.toLowerCase()) score += 200;
  if (query.openLibraryKey && book.identifiers.openLibraryKey?.toUpperCase() === query.openLibraryKey.toUpperCase()) score += 200;
  if (query.iaId && book.identifiers.iaId?.toLowerCase() === query.iaId.toLowerCase()) score += 200;

  const qLower = query.trimmed.toLowerCase();
  const titleLower = book.title.toLowerCase();
  const authorsLower = book.authors.join(' ').toLowerCase();
  const qTokens = tokenize(query.trimmed);

  // Title relevance
  if (qLower && titleLower === qLower) {
    score += 120;
  } else if (qLower && titleLower.includes(qLower)) {
    score += 65;
  }
  if (qTokens.length > 0) {
    const titleMatches = qTokens.filter((t) => titleLower.includes(t)).length;
    const authorMatches = qTokens.filter((t) => authorsLower.includes(t)).length;
    score += (titleMatches / qTokens.length) * 45;
    score += (authorMatches / qTokens.length) * (query.mode === 'author' ? 75 : 25);
  }

  // Download readiness
  if (book.downloadUrlType === 'direct-pdf') score += 30;
  else if (book.downloadUrlType === 'resolvable') score += 18;
  else score += 4;

  // Metadata completeness & multi-source verification bonus
  if (book.coverUrl) score += 6;
  if (book.authors.length > 0) score += 5;
  if (book.isbn13 || book.isbn10) score += 5;
  if (book.publishedYear) score += 3;
  if (book.description) score += 3;
  if (book.fileSizeBytes) score += 4;
  score += Math.min(book.alternateSources.length * 8, 24);

  return Math.round(score * 100) / 100;
}

export function rankBooks(books: BookResult[], query: ParsedQuery): BookResult[] {
  return books
    .map((book) => ({
      ...book,
      relevanceScore: scoreBook(book, query)
    }))
    .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0));
}
