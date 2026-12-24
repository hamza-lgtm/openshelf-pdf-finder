import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';

export interface SourceSearchOptions {
  maxResults: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface BookSource {
  readonly descriptor: SourceDescriptor;
  search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]>;
  resolveDownload?(book: BookResult, signal?: AbortSignal): Promise<Partial<BookResult>>;
  /**
   * Return a human-readable reason when this source cannot handle the query
   * (e.g. missing API key, identifier-only source). Returning undefined means "search normally".
   */
  skipReason?(query: ParsedQuery): string | undefined;
}
