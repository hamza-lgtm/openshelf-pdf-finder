import { describe, expect, it } from 'vitest';
import { filterRelevantBooks, rankBooks } from '../src/core/processing/ranker';
import { parseSearchQuery } from '../src/core/search/queryParser';
import { BookResult } from '../src/shared/types';

function book(overrides: Partial<BookResult>): BookResult {
  return {
    id: overrides.id ?? '1',
    title: overrides.title ?? 'Book',
    authors: overrides.authors ?? [],
    identifiers: overrides.identifiers ?? {},
    format: 'PDF',
    sourceId: 'src',
    sourceName: 'Src',
    sourceUrl: 'https://example.org',
    downloadUrlType: 'landing-page',
    alternateSources: [],
    ...overrides
  };
}

describe('rankBooks', () => {
  it('ranks exact ISBN match and direct PDF ahead of loose matches', () => {
    const q = parseSearchQuery('9780141439518');
    const results = rankBooks(
      [
        book({ id: 'loose', title: 'Something Else', downloadUrlType: 'landing-page' }),
        book({
          id: 'exact',
          title: 'Pride and Prejudice',
          isbn13: '9780141439518',
          downloadUrlType: 'direct-pdf',
          authors: ['Jane Austen']
        })
      ],
      q
    );
    expect(results[0].id).toBe('exact');
    expect((results[0].relevanceScore ?? 0)).toBeGreaterThan(results[1].relevanceScore ?? 0);
  });

  it('prefers direct-pdf over landing-page for identical titles', () => {
    const q = parseSearchQuery('Calculus', 'title');
    const results = rankBooks(
      [
        book({ id: 'page', title: 'Calculus', downloadUrlType: 'landing-page' }),
        book({ id: 'pdf', title: 'Calculus', downloadUrlType: 'direct-pdf' })
      ],
      q
    );
    expect(results[0].id).toBe('pdf');
  });
});

describe('filterRelevantBooks', () => {
  it('removes unrelated noise when querying a multi-word title', () => {
    const q = parseSearchQuery('Forward Deployed Engineering: A Hands-On Guide – Andrew Chatfield');
    const filtered = filterRelevantBooks(
      [
        book({ id: 'noise1', title: 'GWTC-5.0 Gravitational-Wave Catalog', authors: ['LIGO'] }),
        book({ id: 'noise2', title: 'Forecasting with SPSS: A Hands-On Guide', authors: ['Someone'] }),
        book({ id: 'match1', title: 'Forward Deployed Engineering Handbook', authors: ['Open Community'] })
      ],
      q
    );
    expect(filtered.map((b) => b.id)).toEqual(['match1']);
  });

  it('keeps only matching authors in author mode', () => {
    const q = parseSearchQuery('Andrew Chatfield', 'author');
    const filtered = filterRelevantBooks(
      [
        book({ id: 'wrong', title: 'Calculus', authors: ['Gilbert Strang'] }),
        book({ id: 'right', title: 'Field Engineering', authors: ['Andrew Chatfield'] })
      ],
      q
    );
    expect(filtered.map((b) => b.id)).toEqual(['right']);
  });
});
