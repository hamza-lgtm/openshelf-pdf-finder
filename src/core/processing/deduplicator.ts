import { AlternateSource, BookResult, DownloadUrlType } from '../../shared/types';
import { isbn10To13, normalizeDoi, normalizeIsbn } from '../../shared/formatters';

function downloadTypePriority(t: DownloadUrlType): number {
  switch (t) {
    case 'direct-pdf':
      return 3;
    case 'resolvable':
      return 2;
    case 'landing-page':
    default:
      return 1;
  }
}

function normalizeTitle(raw: string): string {
  // Drop subtitle after colon/dash for cross-source matching
  const mainPart = raw.split(/[:\u2014\u2013]/)[0] || raw;
  return mainPart
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPrimaryAuthorSurname(authors: string[]): string {
  const first = authors[0]?.trim();
  if (!first) return '';
  // Handle "Last, First" format (e.g., "Austen, Jane")
  const raw = first.includes(',') ? first.split(',')[0] : first.split(/\s+/).pop() || first;
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function canonicalKeysForBook(book: BookResult): string[] {
  const keys: string[] = [];

  const isbn13 =
    (book.isbn13 && normalizeIsbn(book.isbn13)) ||
    (book.isbn10 && isbn10To13(book.isbn10)) ||
    undefined;
  if (isbn13 && isbn13.length === 13) {
    keys.push(`isbn13:${isbn13}`);
  }

  const doi = book.identifiers.doi ? normalizeDoi(book.identifiers.doi) : undefined;
  if (doi) {
    keys.push(`doi:${doi}`);
  }

  const iaId = book.identifiers.iaId?.trim().toLowerCase();
  if (iaId) {
    keys.push(`ia:${iaId}`);
  }

  const normTitle = normalizeTitle(book.title);
  const surname = extractPrimaryAuthorSurname(book.authors);
  if (normTitle.length >= 4 && surname.length >= 2) {
    keys.push(`ta:${normTitle}|${surname}`);
  }

  return keys;
}

function toAlternate(book: BookResult): AlternateSource {
  return {
    sourceId: book.sourceId,
    sourceName: book.sourceName,
    sourceUrl: book.sourceUrl,
    downloadUrl: book.downloadUrl,
    downloadUrlType: book.downloadUrlType,
    fileSizeBytes: book.fileSizeBytes,
    license: book.license,
    format: book.format
  };
}

function mergeTwo(primary: BookResult, incoming: BookResult): BookResult {
  const pScore = downloadTypePriority(primary.downloadUrlType);
  const iScore = downloadTypePriority(incoming.downloadUrlType);

  let base: BookResult;
  let other: BookResult;

  const pIsPdf = primary.format === 'PDF';
  const iIsPdf = incoming.format === 'PDF';
  const preferIncoming =
    iScore > pScore ||
    (iScore === pScore && iIsPdf && !pIsPdf) ||
    (iScore === pScore && iIsPdf === pIsPdf && Boolean(incoming.coverUrl) && !primary.coverUrl);

  if (preferIncoming) {
    base = { ...incoming };
    other = primary;
  } else {
    base = { ...primary };
    other = incoming;
  }

  // Enrich missing metadata fields from the secondary entry
  if (!base.coverUrl && other.coverUrl) base.coverUrl = other.coverUrl;
  if (!base.isbn10 && other.isbn10) base.isbn10 = other.isbn10;
  if (!base.isbn13 && other.isbn13) base.isbn13 = other.isbn13;
  if (!base.publishedYear && other.publishedYear) base.publishedYear = other.publishedYear;
  if (!base.fileSizeBytes && other.fileSizeBytes) base.fileSizeBytes = other.fileSizeBytes;
  if (!base.license && other.license) base.license = other.license;
  if (!base.language && other.language) base.language = other.language;
  if ((!base.description || (other.description && other.description.length > base.description.length)) && other.description) {
    base.description = other.description;
  }
  if (other.authors.length > base.authors.length) {
    base.authors = other.authors;
  }

  base.identifiers = {
    ...other.identifiers,
    ...base.identifiers
  };

  // Deduplicate alternate sources (exclude primary URL/source match)
  const seen = new Set<string>();
  const primaryKey = `${base.sourceId}|${base.downloadUrl || base.sourceUrl}`;
  seen.add(primaryKey);

  const candidates: AlternateSource[] = [
    ...primary.alternateSources,
    ...incoming.alternateSources,
    toAlternate(other)
  ];

  const mergedAlts: AlternateSource[] = [];
  for (const alt of candidates) {
    const key = `${alt.sourceId}|${alt.downloadUrl || alt.sourceUrl}`;
    if (seen.has(key)) continue;
    seen.add(key);
    mergedAlts.push(alt);
  }
  base.alternateSources = mergedAlts;

  return base;
}

export function deduplicateBooks(books: BookResult[]): BookResult[] {
  const clusters: BookResult[] = [];
  const keyToClusterIdx = new Map<string, number>();

  for (const book of books) {
    const keys = canonicalKeysForBook(book);
    let matchedIdx: number | undefined;
    for (const k of keys) {
      const idx = keyToClusterIdx.get(k);
      if (idx !== undefined) {
        matchedIdx = idx;
        break;
      }
    }

    if (matchedIdx === undefined) {
      const idx = clusters.length;
      clusters.push({ ...book, alternateSources: [...book.alternateSources] });
      for (const k of keys) {
        keyToClusterIdx.set(k, idx);
      }
    } else {
      const merged = mergeTwo(clusters[matchedIdx], book);
      clusters[matchedIdx] = merged;
      // Register all keys of merged book to this cluster index
      for (const k of canonicalKeysForBook(merged)) {
        keyToClusterIdx.set(k, matchedIdx);
      }
    }
  }

  return clusters;
}
