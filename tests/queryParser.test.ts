import { describe, expect, it } from 'vitest';
import { parseSearchQuery } from '../src/core/search/queryParser';
import { isValidIsbn10, isValidIsbn13, isbn10To13, isbn13To10 } from '../src/shared/formatters';

describe('ISBN utilities', () => {
  it('validates ISBN-10 and ISBN-13 checksums', () => {
    expect(isValidIsbn10('0-14-143951-3')).toBe(true);
    expect(isValidIsbn10('0141439514')).toBe(false);
    expect(isValidIsbn13('978-1-947172-10-4')).toBe(true);
    expect(isValidIsbn13('9781947172105')).toBe(false);
  });

  it('converts between ISBN-10 and ISBN-13', () => {
    expect(isbn10To13('0141439513')).toBe('9780141439518');
    expect(isbn13To10('9780141439518')).toBe('0141439513');
    expect(isbn10To13('invalid')).toBeUndefined();
    expect(isbn13To10('9791234567890')).toBeUndefined();
  });
});

describe('parseSearchQuery', () => {
  it('detects ISBN-13 with hyphens and derives ISBN-10', () => {
    const q = parseSearchQuery('978-0-14-143951-8');
    expect(q.detectedType).toBe('isbn13');
    expect(q.mode).toBe('isbn');
    expect(q.isbn13).toBe('9780141439518');
    expect(q.isbn10).toBe('0141439513');
  });

  it('detects ISBN-10 with prefix and derives ISBN-13', () => {
    const q = parseSearchQuery('ISBN: 0141439513');
    expect(q.detectedType).toBe('isbn10');
    expect(q.isbn10).toBe('0141439513');
    expect(q.isbn13).toBe('9780141439518');
  });

  it('detects DOI URLs and bare DOIs', () => {
    const q = parseSearchQuery('https://doi.org/10.5281/zenodo.25502759');
    expect(q.detectedType).toBe('doi');
    expect(q.doi).toBe('10.5281/zenodo.25502759');
  });

  it('detects arXiv IDs and strips version', () => {
    const q = parseSearchQuery('arXiv:2205.01833v2');
    expect(q.detectedType).toBe('arxiv');
    expect(q.arxivId).toBe('2205.01833');
  });

  it('detects Open Library keys and IA prefixed IDs', () => {
    expect(parseSearchQuery('OL66554W').openLibraryKey).toBe('OL66554W');
    expect(parseSearchQuery('ia:prideprejudice00aust').iaId).toBe('prideprejudice00aust');
  });

  it('preserves explicit text modes', () => {
    const q = parseSearchQuery('Jane Austen', 'author');
    expect(q.detectedType).toBe('text');
    expect(q.mode).toBe('author');
  });

  it('splits "Title – Author" into hints and strips punctuation in cleanQuery', () => {
    const q = parseSearchQuery('Forward Deployed Engineering: A Hands-On Guide – Andrew Chatfield');
    expect(q.titleHint).toBe('Forward Deployed Engineering: A Hands-On Guide');
    expect(q.authorHint).toBe('Andrew Chatfield');
    expect(q.cleanQuery).toBe('Forward Deployed Engineering A Hands-On Guide Andrew Chatfield');
  });
});
