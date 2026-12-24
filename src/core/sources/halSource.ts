import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import {
  isValidIsbn10,
  isValidIsbn13,
  isbn10To13,
  isbn13To10,
  normalizeDoi,
  normalizeIsbn,
  parseYear,
  stripHtml
} from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface HalDoc {
  docid?: string | number;
  title_s?: string[];
  authFullName_s?: string[];
  producedDateY_i?: number;
  fileMain_s?: string;
  isbn_s?: string[];
  doiId_s?: string;
  uri_s?: string;
  licence_s?: string[];
  abstract_s?: string[];
  language_s?: string[];
}

interface HalResponse {
  response?: {
    docs?: HalDoc[];
  };
}

export class HalSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'hal',
    name: 'HAL Open Archive',
    description: 'French national open-access archive featuring peer-reviewed books and monographs.',
    homepage: 'https://hal.science',
    licenseSummary: 'Open Access',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author', 'isbn', 'identifier']
  };

  constructor(private readonly http: HttpClient) {}

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const clean = query.trimmed.replace(/["\\]/g, ' ');
    let q = clean;
    if (query.detectedType === 'doi' && query.doi) {
      q = `doiId_s:"${query.doi}"`;
    } else if (query.detectedType === 'isbn13' || query.detectedType === 'isbn10' || query.mode === 'isbn') {
      const isbn = query.isbn13 || query.isbn10 || clean;
      q = `isbn_s:"${isbn}"`;
    } else if (query.mode === 'title') {
      q = `title_t:("${clean}")`;
    } else if (query.mode === 'author') {
      q = `authFullName_t:("${clean}")`;
    }

    const params = new URLSearchParams({
      q,
      fl: 'docid,title_s,authFullName_s,producedDateY_i,fileMain_s,isbn_s,doiId_s,uri_s,licence_s,abstract_s,language_s',
      rows: String(Math.min(Math.max(options.maxResults, 1), 25)),
      wt: 'json'
    });
    params.append('fq', 'docType_s:OUV');
    params.append('fq', 'submitType_s:file');

    const url = `https://api.archives-ouvertes.fr/search/?${params.toString()}`;
    const data = await this.http.getJson<HalResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal
    });

    const results: BookResult[] = [];
    for (const doc of data.response?.docs ?? []) {
      const title = doc.title_s?.[0]?.trim();
      const fileMain = doc.fileMain_s?.trim();
      if (!title || !fileMain || !/^https?:\/\//i.test(fileMain)) continue;

      let isbn10: string | undefined;
      let isbn13: string | undefined;
      for (const raw of doc.isbn_s ?? []) {
        const norm = normalizeIsbn(raw);
        if (!isbn13 && norm.length === 13 && isValidIsbn13(norm)) isbn13 = norm;
        if (!isbn10 && norm.length === 10 && isValidIsbn10(norm)) isbn10 = norm;
      }
      if (!isbn13 && isbn10) isbn13 = isbn10To13(isbn10);
      if (!isbn10 && isbn13) isbn10 = isbn13To10(isbn13);

      const doi = doc.doiId_s ? normalizeDoi(doc.doiId_s) : undefined;
      const docId = String(doc.docid ?? title);

      results.push({
        id: `hal:${docId}`,
        title,
        authors: (doc.authFullName_s ?? []).map((a) => a.trim()).filter(Boolean),
        coverUrl: undefined,
        isbn10,
        isbn13,
        identifiers: { doi },
        publishedYear: parseYear(doc.producedDateY_i),
        format: 'PDF',
        fileSizeBytes: undefined,
        sourceId: this.descriptor.id,
        sourceName: this.descriptor.name,
        sourceUrl: doc.uri_s || fileMain,
        downloadUrl: fileMain,
        downloadUrlType: 'direct-pdf',
        license: doc.licence_s?.[0] || 'Open Access',
        description: stripHtml(doc.abstract_s?.[0]),
        language: doc.language_s?.[0],
        alternateSources: []
      });
    }

    return results;
  }
}
