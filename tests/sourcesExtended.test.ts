import { describe, expect, it } from 'vitest';
import { HttpClient, HeadResult } from '../src/core/http/httpClient';
import { parseSearchQuery } from '../src/core/search/queryParser';
import {
  BhlSource,
  CoreSource,
  DoabSource,
  GoogleBooksSource,
  HathiTrustSource,
  LibreTextsSource,
  NcbiBookshelfSource,
  OapenSource,
  ProjectGutenbergSource,
  StandardEbooksSource,
  UnpaywallSource,
  WikisourceSource
} from '../src/core/sources';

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

describe('Additional 12 legal book sources', () => {
  it('DoabSource parses Atom entries and resolves PDF via doab-check', async () => {
    const http = mockHttp((url) => {
      if (url.includes('open-search')) {
        return `<feed><entry>
          <title>Climate Change and Agriculture</title>
          <id>https://directory.doabooks.org/handle/20.500.12854/67065</id>
          <author><name/></author>
          <published>2019-01-01T00:00:00Z</published>
          <summary>Climate Change and Agriculture\nHussain, Saddam\nA book about climate resilience.</summary>
        </entry></feed>`;
      }
      return {
        status: 'found',
        links: [{ url: 'https://mts.intechopen.com/storage/books/8298/authors_book.pdf' }]
      };
    });

    const src = new DoabSource(http);
    const hits = await src.search(parseSearchQuery('climate'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].authors).toEqual(['Hussain, Saddam']);
    expect(hits[0].downloadUrlType).toBe('resolvable');

    const resolved = await src.resolveDownload!(hits[0]);
    expect(resolved.downloadUrl).toContain('.pdf');
    expect(resolved.downloadUrlType).toBe('direct-pdf');
  });

  it('OapenSource parses Atom entries and resolves bitstream PDF via OAI-PMH xoai', async () => {
    const http = mockHttp((url) => {
      if (url.includes('open-search')) {
        return `<feed><entry>
          <title>Scientific Programming with Python</title>
          <id>https://library.oapen.org/handle/20.500.12657/39979</id>
          <author><name>Sundnes, Joakim</name></author>
          <published>2020-01-01T00:00:00Z</published>
          <summary>Intro\nSundnes\nLearn Python.</summary>
        </entry></feed>`;
      }
      return `<OAI-PMH>
        <field name="url">https://library.oapen.org/bitstream/20.500.12657/39979/1/book.pdf</field>
        <field name="size">1964276</field>
        <field name="url">https://library.oapen.org/bitstream/20.500.12657/39979/3/book.jpg</field>
      </OAI-PMH>`;
    });

    const src = new OapenSource(http);
    const hits = await src.search(parseSearchQuery('python'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    const resolved = await src.resolveDownload!(hits[0]);
    expect(resolved.downloadUrl).toContain('book.pdf');
    expect(resolved.fileSizeBytes).toBe(1964276);
    expect(resolved.coverUrl).toContain('book.jpg');
  });

  it('ProjectGutenbergSource parses OPDS into direct EPUB downloads', async () => {
    const xml = `<feed><entry>
      <id>https://www.gutenberg.org/ebooks/1342.opds</id>
      <title>Pride and Prejudice</title>
      <content type="text">Jane Austen</content>
    </entry></feed>`;
    const src = new ProjectGutenbergSource(mockHttp(() => xml));
    const hits = await src.search(parseSearchQuery('pride'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].format).toBe('EPUB');
    expect(hits[0].downloadUrl).toBe('https://www.gutenberg.org/ebooks/1342.epub.images');
  });

  it('StandardEbooksSource parses RDFa list into direct EPUB downloads', async () => {
    const html = `<ol class="ebooks-list">
      <li typeof="schema:Book" about="/ebooks/jane-austen/pride-and-prejudice">
        <a href="/ebooks/jane-austen/pride-and-prejudice" property="schema:url">
          <img src="/images/covers/pa.jpg" />
          <span property="schema:name">Pride and Prejudice</span>
        </a>
        <p class="author"><a href="/ebooks/jane-austen"><span property="schema:name">Jane Austen</span></a></p>
      </li>
    </ol>`;
    const src = new StandardEbooksSource(mockHttp(() => html));
    const hits = await src.search(parseSearchQuery('pride'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].format).toBe('EPUB');
    expect(hits[0].downloadUrl).toContain('jane-austen_pride-and-prejudice.epub');
    expect(hits[0].coverUrl).toBe('https://standardebooks.org/images/covers/pa.jpg');
  });

  it('HathiTrustSource skips text queries and returns only full-view items for identifiers', async () => {
    const http = mockHttp(() => ({
      records: { r1: { recordURL: 'https://catalog.hathitrust.org/Record/1', titles: ['Public Vol'], publishDates: ['1916'] } },
      items: [
        { fromRecord: 'r1', htid: 'mdp.1', itemURL: 'https://babel.hathitrust.org/cgi/pt?id=mdp.1', rightsCode: 'pd', usRightsString: 'Full view' },
        { fromRecord: 'r1', htid: 'mdp.2', itemURL: 'https://babel.hathitrust.org/cgi/pt?id=mdp.2', rightsCode: 'ic', usRightsString: 'Limited (search-only)' }
      ]
    }));
    const src = new HathiTrustSource(http);
    expect(src.skipReason!(parseSearchQuery('pride and prejudice'))).toBeDefined();
    expect(src.skipReason!(parseSearchQuery('oclc:1047487'))).toBeUndefined();

    const hits = await src.search(parseSearchQuery('oclc:1047487'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].title).toBe('Public Vol');
  });

  it('LibreTextsSource caches catalog and returns matching direct PDFs', async () => {
    const http = mockHttp(() => ({
      books: [
        {
          bookID: 'math-1',
          title: 'Calculus Fundamentals',
          author: 'Jane Doe',
          subject: 'Mathematics',
          license: 'CC BY',
          links: { online: 'https://math.libretexts.org/calc', pdf: 'https://downloads.libretexts.org/api/v1/download/math-1/pdf' }
        }
      ]
    }));
    const src = new LibreTextsSource(http);
    const hits = await src.search(parseSearchQuery('calculus'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].downloadUrlType).toBe('direct-pdf');
  });

  it('WikisourceSource builds wiki page landing links', async () => {
    const http = mockHttp(() => ({
      query: { search: [{ pageid: 42, title: 'Pride and Prejudice (1817)', snippet: '<b>Novel</b>' }] }
    }));
    const src = new WikisourceSource(http);
    const hits = await src.search(parseSearchQuery('pride'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].sourceUrl).toContain('Pride_and_Prejudice_(1817)');
  });

  it('NcbiBookshelfSource performs esearch + esummary', async () => {
    const http = mockHttp((url) => {
      if (url.includes('esearch')) return { esearchresult: { idlist: ['123'] } };
      return {
        result: {
          uids: ['123'],
          '123': {
            accessionid: 'NBK123',
            pubdate: '2024/01/01',
            bookinfo: '<Title>Clinical Diabetes Guide</Title><Contributors>Smith J.</Contributors>'
          }
        }
      };
    });
    const src = new NcbiBookshelfSource(http);
    const hits = await src.search(parseSearchQuery('diabetes'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].title).toBe('Clinical Diabetes Guide');
    expect(hits[0].sourceUrl).toContain('NBK123');
  });

  it('CoreSource maps open-access book results', async () => {
    const http = mockHttp(() => ({
      results: [
        {
          id: 99,
          title: 'Gaussian Processes for Machine Learning',
          authors: [{ name: 'Carl Rasmussen' }],
          yearPublished: 2006,
          downloadUrl: 'https://core.ac.uk/download/pdf/99.pdf'
        }
      ]
    }));
    const src = new CoreSource(http);
    const hits = await src.search(parseSearchQuery('machine learning'), { maxResults: 5 });
    expect(hits).toHaveLength(1);
    expect(hits[0].downloadUrlType).toBe('direct-pdf');
  });

  it('UnpaywallSource, BhlSource, and GoogleBooksSource gate on credentials cleanly', async () => {
    const unpaywallNoEmail = new UnpaywallSource(mockHttp(() => ({})), () => '');
    expect(unpaywallNoEmail.skipReason!(parseSearchQuery('pride'))).toContain('DOI');
    expect(unpaywallNoEmail.skipReason!(parseSearchQuery('10.5281/zenodo.123'))).toContain('email');

    const unpaywall = new UnpaywallSource(
      mockHttp(() => ({
        is_oa: true,
        doi: '10.5281/zenodo.123',
        title: 'OA Work',
        best_oa_location: { url_for_pdf: 'https://zenodo.org/work.pdf', license: 'cc-by' }
      })),
      () => 'reader@example.org'
    );
    const uHits = await unpaywall.search(parseSearchQuery('10.5281/zenodo.123'), { maxResults: 5 });
    expect(uHits).toHaveLength(1);
    expect(uHits[0].downloadUrl).toBe('https://zenodo.org/work.pdf');

    const bhlNoKey = new BhlSource(mockHttp(() => ({})), () => '');
    expect(bhlNoKey.skipReason!()).toContain('BHL');

    const bhl = new BhlSource(
      mockHttp(() => ({
        Result: [{ TitleID: 1, Title: 'Birds of Europe', Date: '1890', TitleUrl: 'https://biodiversitylibrary.org/item/1' }]
      })),
      () => 'demo-key'
    );
    const bHits = await bhl.search(parseSearchQuery('birds'), { maxResults: 5 });
    expect(bHits).toHaveLength(1);

    const gbNoKey = new GoogleBooksSource(mockHttp(() => ({})), () => '');
    expect(gbNoKey.skipReason!()).toContain('Google Books');

    const gb = new GoogleBooksSource(
      mockHttp(() => ({
        items: [
          {
            id: 'abc',
            volumeInfo: { title: 'Free Classic', authors: ['Author'], infoLink: 'https://books.google.com/abc' },
            accessInfo: { publicDomain: true, pdf: { downloadLink: 'https://books.google.com/abc.pdf' } }
          },
          {
            id: 'paid',
            volumeInfo: { title: 'Paid Book' },
            saleInfo: { saleability: 'FOR_SALE' },
            accessInfo: { publicDomain: false }
          }
        ]
      })),
      () => 'demo-key'
    );
    const gHits = await gb.search(parseSearchQuery('classic'), { maxResults: 5 });
    expect(gHits).toHaveLength(1);
    expect(gHits[0].title).toBe('Free Classic');
  });
});
