import { ParsedQuery, SearchMode } from '../../shared/types';
import {
  isValidIsbn10,
  isValidIsbn13,
  isbn10To13,
  isbn13To10,
  normalizeDoi,
  normalizeIsbn
} from '../../shared/formatters';

const ARXIV_NEW_RE = /^(?:arxiv:\s*)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i;
const ARXIV_OLD_RE = /^(?:arxiv:\s*)?([a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?)$/i;
const OL_KEY_RE = /^(?:\/?(?:works|books)\/)?(OL\d+[WM])$/i;
const IA_PREFIX_RE = /^(?:ia|archive):\s*([A-Za-z0-9._-]+)$/i;
const AUTHOR_NAME_RE = /^[A-Z][a-zA-Z'’-]+(?:\s+[A-Z]\.?[a-zA-Z'’-]*){1,3}$/;

function sanitizeCleanQuery(raw: string): string {
  return raw
    .replace(/[\u2013\u2014:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTitleAndAuthor(trimmed: string): { titleHint?: string; authorHint?: string } {
  const parts = trimmed.split(/\s+[\u2013\u2014-]\s+/);
  if (parts.length === 2) {
    const left = parts[0].trim();
    const right = parts[1].trim();
    if (left.length >= 3 && AUTHOR_NAME_RE.test(right)) {
      return { titleHint: left, authorHint: right };
    }
  }
  return {};
}

export function parseSearchQuery(raw: string, mode: SearchMode = 'all'): ParsedQuery {
  const trimmed = raw.trim();
  const { titleHint, authorHint } = splitTitleAndAuthor(trimmed);
  const base: ParsedQuery = {
    raw,
    trimmed,
    cleanQuery: sanitizeCleanQuery(trimmed),
    titleHint,
    authorHint,
    mode,
    detectedType: 'text'
  };

  if (!trimmed) return base;

  // Strip optional "isbn:" prefix for ISBN detection
  const isbnCandidateRaw = trimmed.replace(/^isbn(?:-?(?:10|13))?:\s*/i, '');
  const compactIsbn = normalizeIsbn(isbnCandidateRaw);
  const looksLikeIsbnChars = /^[0-9Xx\-\s]+$/.test(isbnCandidateRaw);

  if (looksLikeIsbnChars || /^isbn/i.test(trimmed)) {
    if (compactIsbn.length === 13 && isValidIsbn13(compactIsbn)) {
      return {
        ...base,
        mode: mode === 'all' ? 'isbn' : mode,
        detectedType: 'isbn13',
        isbn13: compactIsbn,
        isbn10: isbn13To10(compactIsbn)
      };
    }
    if (compactIsbn.length === 10 && isValidIsbn10(compactIsbn)) {
      return {
        ...base,
        mode: mode === 'all' ? 'isbn' : mode,
        detectedType: 'isbn10',
        isbn10: compactIsbn,
        isbn13: isbn10To13(compactIsbn)
      };
    }
  }

  // DOI detection
  const doi = normalizeDoi(trimmed);
  if (doi) {
    return {
      ...base,
      mode: mode === 'all' ? 'identifier' : mode,
      detectedType: 'doi',
      doi
    };
  }

  // arXiv ID detection
  const arxivMatch = trimmed.match(ARXIV_NEW_RE) || trimmed.match(ARXIV_OLD_RE);
  if (arxivMatch) {
    return {
      ...base,
      mode: mode === 'all' ? 'identifier' : mode,
      detectedType: 'arxiv',
      arxivId: arxivMatch[1].replace(/v\d+$/i, '')
    };
  }

  // Open Library key detection
  const olMatch = trimmed.match(OL_KEY_RE);
  if (olMatch) {
    return {
      ...base,
      mode: mode === 'all' ? 'identifier' : mode,
      detectedType: 'openlibrary',
      openLibraryKey: olMatch[1].toUpperCase()
    };
  }

  // Explicit Internet Archive identifier prefix
  const iaMatch = trimmed.match(IA_PREFIX_RE);
  if (iaMatch) {
    return {
      ...base,
      mode: mode === 'all' ? 'identifier' : mode,
      detectedType: 'ia',
      iaId: iaMatch[1]
    };
  }

  return base;
}
