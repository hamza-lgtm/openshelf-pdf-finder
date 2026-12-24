import { describe, expect, it } from 'vitest';
import { deduplicateBooks } from '../src/core/processing/deduplicator';
import { BookResult } from '../src/shared/types';

function makeBook(overrides: Partial<BookResult>): BookResult {
  return {
    id: overrides.id ?? 'test:1',
    title: overrides.title ?? 'Sample Book',
    authors: overrides.authors ?? ['Jane Austen'],
    identifiers: overrides.identifiers ?? {},
    format: 'PDF',
    sourceId: overrides.sourceId ?? 'src-a',
    sourceName: overrides.sourceName ?? 'Source A',
    sourceUrl: overrides.sourceUrl ?? 'https://example.org/book',
    downloadUrl: overrides.downloadUrl,
    downloadUrlType: overrides.downloadUrlType ?? 'landing-page',
    alternateSources: overrides.alternateSources ?? [],
    ...overrides
  };
}

describe('deduplicateBooks', () => {
  it('merges ISBN-10 and ISBN-13 matches and prefers direct-pdf', () => {
    const a = makeBook({
      id: 'otl:1',
      title: 'Pride and Prejudice',
      isbn10: '0141439513',
      sourceId: 'open-textbook-library',
      sourceName: 'Open Textbook Library',
      downloadUrl: 'https://example.org/landing',
      downloadUrlType: 'landing-page',
      description: 'Short description'
    });
    const b = makeBook({
      id: 'os:1',
      title: 'Pride and Prejudice',
      isbn13: '9780141439518',
      coverUrl: 'https://example.org/cover.jpg',
      sourceId: 'openstax',
      sourceName: 'OpenStax',
      downloadUrl: 'https://example.org/book.pdf',
      downloadUrlType: 'direct-pdf',
      fileSizeBytes: 5_000_000,
      description: 'A much richer and longer description of this classic novel.'
    });

    const out = deduplicateBooks([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0].sourceId).toBe('openstax');
    expect(out[0].downloadUrlType).toBe('direct-pdf');
    expect(out[0].isbn10).toBe('0141439513');
    expect(out[0].isbn13).toBe('9780141439518');
    expect(out[0].coverUrl).toBe('https://example.org/cover.jpg');
    expect(out[0].fileSizeBytes).toBe(5_000_000);
    expect(out[0].alternateSources).toHaveLength(1);
    expect(out[0].alternateSources[0].sourceId).toBe('open-textbook-library');
  });

  it('merges Open Library and Internet Archive entries sharing an iaId', () => {
    const ia = makeBook({
      id: 'ia:pride00aust',
      title: 'Pride and Prejudice',
      identifiers: { iaId: 'pride00aust' },
      sourceId: 'internet-archive',
      sourceName: 'Internet Archive',
      downloadUrlType: 'resolvable'
    });
    const ol = makeBook({
      id: 'ol:OL66554W',
      title: 'Pride and Prejudice',
      identifiers: { iaId: 'pride00aust', openLibraryKey: 'OL66554W' },
      coverUrl: 'https://covers.openlibrary.org/b/id/123-M.jpg',
      sourceId: 'open-library',
      sourceName: 'Open Library',
      downloadUrlType: 'resolvable'
    });

    const out = deduplicateBooks([ia, ol]);
    expect(out).toHaveLength(1);
    expect(out[0].coverUrl).toContain('openlibrary.org');
    expect(out[0].identifiers.openLibraryKey).toBe('OL66554W');
    expect(out[0].alternateSources).toHaveLength(1);
  });

  it('merges by DOI and by normalized title + author surname', () => {
    const z = makeBook({
      id: 'zen:1',
      title: 'Calculus I for Engineers: A Narrative Textbook',
      authors: ['Bingol, Bartu'],
      identifiers: { doi: '10.5281/zenodo.12345' },
      sourceId: 'zenodo',
      sourceName: 'Zenodo',
      downloadUrl: 'https://zenodo.org/files/calc.pdf',
      downloadUrlType: 'direct-pdf'
    });
    const oa = makeBook({
      id: 'oa:1',
      title: 'The Calculus I for Engineers',
      authors: ['Bartu Bingol'],
      identifiers: { doi: 'https://doi.org/10.5281/ZENODO.12345' },
      sourceId: 'openalex',
      sourceName: 'OpenAlex',
      downloadUrl: 'https://openalex.org/calc.pdf',
      downloadUrlType: 'direct-pdf'
    });

    const out = deduplicateBooks([z, oa]);
    expect(out).toHaveLength(1);
    expect(out[0].alternateSources).toHaveLength(1);
  });

  it('keeps distinct books separate', () => {
    const a = makeBook({ id: '1', title: 'Calculus Volume 1', authors: ['Gilbert Strang'] });
    const b = makeBook({ id: '2', title: 'Linear Algebra', authors: ['Gilbert Strang'] });
    expect(deduplicateBooks([a, b])).toHaveLength(2);
  });
});
