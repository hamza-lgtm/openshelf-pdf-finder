import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import {
  isbn10To13,
  isbn13To10,
  normalizeIsbn,
  parseYear,
  stripHtml
} from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface GoogleVolume {
  id: string;
  volumeInfo?: {
    title?: string;
    authors?: string[];
    publishedDate?: string;
    description?: string;
    language?: string;
    infoLink?: string;
    imageLinks?: {
      thumbnail?: string;
      smallThumbnail?: string;
    };
    industryIdentifiers?: Array<{ type?: string; identifier?: string }>;
  };
  saleInfo?: {
    saleability?: string;
  };
  accessInfo?: {
    publicDomain?: boolean;
    pdf?: { isAvailable?: boolean; downloadLink?: string };
    epub?: { isAvailable?: boolean; downloadLink?: string };
  };
}

interface GoogleBooksResponse {
  items?: GoogleVolume[];
}

export class GoogleBooksSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'google-books',
    name: 'Google Books (Free)',
    description: 'Public-domain and free ebooks from Google Books (requires Google Books API key in Settings).',
    homepage: 'https://books.google.com',
    licenseSummary: 'Public Domain / Free eBooks',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn']
  };

  constructor(
    private readonly http: HttpClient,
    private readonly getApiKey: () => string = () => ''
  ) {}

  skipReason(): string | undefined {
    if (!this.getApiKey().trim()) return 'Add a Google Books API key in Settings';
    return undefined;
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const key = this.getApiKey().trim();
    if (!key) return [];

    let gbQuery = query.titleHint || query.cleanQuery || query.trimmed;
    if (query.isbn13 || query.isbn10 || query.mode === 'isbn') {
      gbQuery = `isbn:${query.isbn13 || query.isbn10 || query.trimmed}`;
    } else if (query.mode === 'title') {
      gbQuery = `intitle:${gbQuery}`;
    } else if (query.mode === 'author') {
      gbQuery = `inauthor:${gbQuery}`;
    }

    const params = new URLSearchParams({
      q: gbQuery,
      filter: 'free-ebooks',
      maxResults: String(Math.min(Math.max(options.maxResults, 1), 20)),
      key
    });

    const url = `https://www.googleapis.com/books/v1/volumes?${params.toString()}`;
    const data = await this.http.getJson<GoogleBooksResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    for (const item of data.items ?? []) {
      const info = item.volumeInfo;
      if (!info?.title) continue;

      // Strictly require public domain or explicitly free saleability.
      const isFree =
        item.accessInfo?.publicDomain === true ||
        item.saleInfo?.saleability === 'FREE';
      if (!isFree) continue;

      const pdfLink = item.accessInfo?.pdf?.downloadLink;
      const epubLink = item.accessInfo?.epub?.downloadLink;
      const downloadUrl = pdfLink || epubLink || info.infoLink;
      const format = pdfLink ? 'PDF' : epubLink ? 'EPUB' : 'PDF';
      const downloadUrlType = pdfLink || epubLink ? 'direct-pdf' : 'landing-page';

      let isbn10: string | undefined;
      let isbn13: string | undefined;
      for (const id of info.industryIdentifiers ?? []) {
        if (!id.identifier) continue;
        const norm = normalizeIsbn(id.identifier);
        if (id.type === 'ISBN_13') isbn13 = norm;
        if (id.type === 'ISBN_10') isbn10 = norm;
      }
      if (!isbn13 && isbn10) isbn13 = isbn10To13(isbn10);
      if (!isbn10 && isbn13) isbn10 = isbn13To10(isbn13);

      const rawThumb = info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail;
      const coverUrl = rawThumb ? rawThumb.replace(/^http:\/\//i, 'https://') : undefined;

      results.push({
        id: `gbooks:${item.id}`,
        title: info.title.trim(),
        authors: (info.authors ?? []).map((a) => a.trim()).filter(Boolean),
        coverUrl,
        isbn10,
        isbn13,
        identifiers: {},
        publishedYear: parseYear(info.publishedDate),
        format,
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: info.infoLink || `https://books.google.com/books?id=${item.id}`,
        downloadUrl,
        downloadUrlType,
        license: item.accessInfo?.publicDomain ? 'Public Domain' : 'Free eBook',
        description: stripHtml(info.description),
        language: info.language,
        alternateSources: []
      });
    }

    return results;
  }
}
