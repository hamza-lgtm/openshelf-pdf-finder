import { describe, expect, it } from 'vitest';
import { HttpClient, HeadResult } from '../src/core/http/httpClient';
import { parseSearchQuery } from '../src/core/search/queryParser';
import {
  ArxivSource,
  createDefaultSourceRegistry,
  FreeProgrammingBooksSource,
  GitHubBooksSource,
  HalSource,
  IaMetadataResolver,
  InternetArchiveSource,
  OpenAlexSource,
  OpenLibrarySource,
  OpenStaxSource,
  OpenTextbookLibrarySource,
  ZenodoSource
} from '../src/core/sources';
import { parseFreeProgrammingBooksMarkdown } from '../src/core/sources/freeProgrammingBooksSource';

function mockHttp(handler: (url: string) => unknown): HttpClient {
  return {
    getJson: async <T>(url: string) => handler(url) as T,
    getText: async (url: string) => String(handler(url)),
    head: async (url: string): Promise<HeadResult> => ({ ok: true, status: 200, url }),
    fetchStream: async () => {
      throw new Error('Not used');
    }
  };
}

describe('Source adapters (legal filtering & parsing)', () => {
  it('InternetArchiveSource excludes access-restricted items and resolves best PDF', async () => {
    const http = mockHttp((url) => {
      if (url.includes('advancedsearch.php')) {
        return {
          response: {
            docs: [
              { identifier: 'open-book', title: 'Open Book', creator: ['Alice'], year: 1920, 'access-restricted-item': 'false' },
              { identifier: 'borrow-only', title: 'Restricted Book', 'access-restricted-item': 'true' }
            ]
          }
        };
      }
      return {
        result: [
          { name: 'book_encrypted.pdf', format: 'PDF', size: '99999' },
          { name: 'open-book.pdf', format: 'Text PDF', source: 'original', size: '123456' }
        ]
      };
    });

    const source = new InternetArchiveSource(http, new IaMetadataResolver(http));
    const results = await source.search(parseSearchQuery('open book'), { maxResults: 10 });
    expect(results).toHaveLength(1);
    expect(results[0].identifiers.iaId).toBe('open-book');

    const resolved = await source.resolveDownload!(results[0]);
    expect(resolved.downloadUrl).toBe('https://archive.org/download/open-book/open-book.pdf');
    expect(resolved.fileSizeBytes).toBe(123456);
    expect(resolved.downloadUrlType).toBe('direct-pdf');
  });

  it('OpenLibrarySource keeps only public-scan books with IA identifiers', async () => {
    const http = mockHttp(() => ({
      docs: [
        { key: '/works/OL1W', title: 'Public Book', author_name: ['Bob'], ebook_access: 'public', ia: ['pub1'] },
        { key: '/works/OL2W', title: 'Borrow Book', ebook_access: 'borrowable', ia: ['bor1'] },
        { key: '/works/OL3W', title: 'No IA', ebook_access: 'public', ia: [] }
      ]
    }));
    const source = new OpenLibrarySource(http, new IaMetadataResolver(http));
    const results = await source.search(parseSearchQuery('public'), { maxResults: 10 });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Public Book');
  });

  it('OpenStaxSource filters live textbooks with PDF URLs and matches ISBN', async () => {
    const http = mockHttp(() => ({
      items: [
        {
          id: 10,
          title: 'Calculus Volume 1',
          book_state: 'live',
          digital_isbn_13: '978-1-947172-10-4',
          high_resolution_pdf_url: 'https://assets.openstax.org/calc1.pdf',
          authors: [{ value: { name: 'Gilbert Strang' } }]
        },
        {
          id: 11,
          title: 'Draft Book',
          book_state: 'draft',
          high_resolution_pdf_url: 'https://assets.openstax.org/draft.pdf'
        }
      ]
    }));
    const source = new OpenStaxSource(http);
    const byIsbn = await source.search(parseSearchQuery('9781947172104'), { maxResults: 10 });
    expect(byIsbn).toHaveLength(1);
    expect(byIsbn[0].downloadUrl).toBe('https://assets.openstax.org/calc1.pdf');
    expect(byIsbn[0].downloadUrlType).toBe('direct-pdf');
  });

  it('OpenTextbookLibrarySource uses q= param and distinguishes direct PDF vs landing page', async () => {
    const seenUrls: string[] = [];
    const http = mockHttp((url) => {
      seenUrls.push(url);
      return {
        data: [
          { id: 1, title: 'Direct PDF Book', formats: [{ type: 'PDF', url: 'https://example.org/book.pdf' }] },
          { id: 2, title: 'Web Portal Book', formats: [{ type: 'PDF', url: 'https://biz.libretexts.org/book' }] },
          { id: 3, title: 'Unrelated Calculus', formats: [{ type: 'PDF', url: 'https://example.org/calc.pdf' }] }
        ]
      };
    });
    const source = new OpenTextbookLibrarySource(http);
    const results = await source.search(parseSearchQuery('book'), { maxResults: 10 });
    expect(seenUrls[0]).toContain('q=book');
    expect(seenUrls[0]).toContain('formats%5B%5D=PDF');
    expect(results).toHaveLength(2);
    expect(results[0].downloadUrlType).toBe('direct-pdf');
    expect(results[1].downloadUrlType).toBe('landing-page');
  });

  it('ZenodoSource parses open-access book PDFs with size and DOI', async () => {
    const http = mockHttp(() => ({
      hits: {
        hits: [
          {
            id: 42,
            doi: '10.5281/zenodo.42',
            metadata: {
              title: 'Open Physics',
              access_right: 'open',
              publication_date: '2025-04-01',
              creators: [{ name: 'Dr. Ada' }],
              license: { id: 'cc-by-4.0' }
            },
            files: [{ key: 'physics.pdf', size: 2048000, links: { self: 'https://zenodo.org/api/records/42/files/physics.pdf/content' } }]
          },
          {
            id: 43,
            metadata: { title: 'Closed Book', access_right: 'closed' },
            files: []
          }
        ]
      }
    }));
    const source = new ZenodoSource(http);
    const results = await source.search(parseSearchQuery('physics'), { maxResults: 10 });
    expect(results).toHaveLength(1);
    expect(results[0].fileSizeBytes).toBe(2048000);
    expect(results[0].identifiers.doi).toBe('10.5281/zenodo.42');
  });

  it('HalSource parses OUV fileMain_s records', async () => {
    const http = mockHttp(() => ({
      response: {
        docs: [
          {
            docid: '999',
            title_s: ['Graph Theory Notes'],
            authFullName_s: ['Claire Martin'],
            producedDateY_i: 2023,
            fileMain_s: 'https://hal.science/hal-00999/document',
            uri_s: 'https://hal.science/hal-00999'
          }
        ]
      }
    }));
    const source = new HalSource(http);
    const results = await source.search(parseSearchQuery('graph'), { maxResults: 10 });
    expect(results).toHaveLength(1);
    expect(results[0].downloadUrl).toBe('https://hal.science/hal-00999/document');
  });

  it('OpenAlexSource keeps OA books with a direct pdf_url', async () => {
    const http = mockHttp(() => ({
      results: [
        {
          id: 'https://openalex.org/W1',
          title: 'OA Book With PDF',
          doi: 'https://doi.org/10.1000/test',
          publication_year: 2024,
          open_access: { is_oa: true },
          best_oa_location: {
            is_oa: true,
            pdf_url: 'https://repo.org/book.pdf',
            landing_page_url: 'https://repo.org/book',
            license: 'cc-by',
            source: { display_name: 'MIT Press' }
          },
          abstract_inverted_index: { Open: [0], book: [1] }
        },
        {
          id: 'https://openalex.org/W2',
          title: 'OA Book Without PDF',
          open_access: { is_oa: true },
          best_oa_location: { is_oa: true, pdf_url: null }
        }
      ]
    }));
    const source = new OpenAlexSource(http);
    const results = await source.search(parseSearchQuery('book'), { maxResults: 10 });
    expect(results).toHaveLength(1);
    expect(results[0].description).toBe('Open book');
    expect(results[0].sourceName).toContain('MIT Press');
  });

  it('ArxivSource parses Atom XML entries into direct PDF links', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>http://arxiv.org/abs/2205.01833v2</id>
          <title>Linear Algebra Lecture Notes</title>
          <summary>Comprehensive notes for undergraduates.</summary>
          <published>2022-05-04T00:00:00Z</published>
          <author><name>Prof. Smith</name></author>
        </entry>
      </feed>`;
    const source = new ArxivSource(mockHttp(() => xml));
    const results = await source.search(parseSearchQuery('2205.01833'), { maxResults: 5 });
    expect(results).toHaveLength(1);
    expect(results[0].downloadUrl).toBe('https://arxiv.org/pdf/2205.01833.pdf');
    expect(results[0].identifiers.arxivId).toBe('2205.01833');
    expect(results[0].publishedYear).toBe(2022);
  });

  it('FreeProgrammingBooksSource parses markdown catalog and matches queries', async () => {
    const md = `
### Algorithms & Data Structures
* [Algorithms](https://jeffe.cs.illinois.edu/book/Algorithms-JeffE.pdf) - Jeff Erickson (PDF) (CC BY)
* [Non PDF Site](https://example.org/html-only) - Someone (HTML)
* [Open Guide](https://open.umn.edu/guide) - Paul Bible (PDF)
`;
    const parsed = parseFreeProgrammingBooksMarkdown(md);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].downloadUrlType).toBe('direct-pdf');
    expect(parsed[1].downloadUrlType).toBe('landing-page');

    const source = new FreeProgrammingBooksSource(mockHttp(() => md));
    const hits = await source.search(parseSearchQuery('Algorithms Erickson'), { maxResults: 10 });
    expect(hits).toHaveLength(1);
    expect(hits[0].title).toBe('Algorithms');
    expect(hits[0].license).toBe('CC BY');
  });

  it('GitHubBooksSource finds handbook repos and resolves English PDF and cover', async () => {
    const http = mockHttp((url) => {
      if (url.includes('/search/repositories')) {
        return {
          items: [
            {
              id: 1,
              name: 'FDE-Handbook',
              full_name: 'goday-org/FDE-Handbook',
              html_url: 'https://github.com/goday-org/FDE-Handbook',
              description: 'A production-ready handbook for Forward Deployed Engineers.',
              stargazers_count: 56,
              owner: { login: 'goday-org' },
              license: { spdx_id: 'MIT' },
              updated_at: '2026-10-01T00:00:00Z'
            },
            {
              id: 2,
              name: 'random-cli',
              full_name: 'user/random-cli',
              html_url: 'https://github.com/user/random-cli',
              description: 'Just a CLI utility.'
            }
          ]
        };
      }
      if (url.endsWith('/contents')) {
        return [
          { name: 'cover_giraffe.png', type: 'file', size: 1000, download_url: 'https://raw.githubusercontent.com/goday-org/FDE-Handbook/main/cover_giraffe.png' },
          { name: 'fde_handbook_zh.pdf', type: 'file', size: 6000000, download_url: 'https://raw.githubusercontent.com/goday-org/FDE-Handbook/main/fde_handbook_zh.pdf' },
          { name: 'fde_handbook_en.pdf', type: 'file', size: 2127850, download_url: 'https://raw.githubusercontent.com/goday-org/FDE-Handbook/main/fde_handbook_en.pdf' }
        ];
      }
      return [];
    });

    const source = new GitHubBooksSource(http);
    const results = await source.search(parseSearchQuery('Forward Deployed Engineering'), { maxResults: 5 });
    expect(results).toHaveLength(1);
    expect(results[0].identifiers.githubRepo).toBe('goday-org/FDE-Handbook');
    expect(results[0].downloadUrlType).toBe('resolvable');

    const resolved = await source.resolveDownload!(results[0]);
    expect(resolved.downloadUrl).toContain('fde_handbook_en.pdf');
    expect(resolved.fileSizeBytes).toBe(2127850);
    expect(resolved.coverUrl).toContain('cover_giraffe.png');
    expect(resolved.downloadUrlType).toBe('direct-pdf');
  });

  it('createDefaultSourceRegistry registers exactly 22 legal sources without PDF Drive', () => {
    const registry = createDefaultSourceRegistry(mockHttp(() => ({})));
    const descriptors = registry.getDescriptors();
    expect(descriptors).toHaveLength(22);
    expect(descriptors.some((d) => d.id === 'pdf-drive-source')).toBe(false);
    expect(descriptors.some((d) => /pdf\s*drive/i.test(d.name))).toBe(false);
  });
});
