import {
  BookResult,
  InspectBookResult,
  SearchQuery,
  SearchResponse,
  SourceSearchStatus
} from '../../shared/types';
import { HttpClient, TimeoutError } from '../http/httpClient';
import { deduplicateBooks } from '../processing/deduplicator';
import { filterRelevantBooks, rankBooks } from '../processing/ranker';
import { BookSource } from '../sources/BookSource';
import { SourceRegistry } from '../sources/SourceRegistry';
import { parseSearchQuery } from './queryParser';

export interface SearchOrchestratorOptions {
  perSourceTimeoutMs?: number;
  defaultMaxResults?: number;
}

function sourceSupportsQuery(source: BookSource, queryMode: string): boolean {
  return source.descriptor.supportsModes.includes(queryMode as never);
}

export class SearchOrchestrator {
  private readonly perSourceTimeoutMs: number;
  private readonly defaultMaxResults: number;

  constructor(
    private readonly registry: SourceRegistry,
    private readonly http: HttpClient,
    options: SearchOrchestratorOptions = {}
  ) {
    this.perSourceTimeoutMs = options.perSourceTimeoutMs ?? 12000;
    this.defaultMaxResults = options.defaultMaxResults ?? 12;
  }

  async search(input: SearchQuery, signal?: AbortSignal): Promise<SearchResponse> {
    const startTime = Date.now();
    const parsed = parseSearchQuery(input.raw, input.mode);

    if (!parsed.trimmed) {
      return {
        query: parsed,
        results: [],
        sourceStatuses: [],
        totalRawCount: 0,
        deduplicatedCount: 0,
        durationMs: 0
      };
    }

    const enabledSources = this.registry.getEnabled(input.enabledSources);
    const maxResults = input.maxResultsPerSource ?? this.defaultMaxResults;

    const settled = await Promise.allSettled(
      enabledSources.map(async (source): Promise<{ status: SourceSearchStatus; books: BookResult[] }> => {
        if (!sourceSupportsQuery(source, parsed.mode) && parsed.mode !== 'all') {
          // Still skip cleanly when mode is strictly unsupported (e.g., ISBN on arXiv).
          if (parsed.mode === 'isbn' && !source.descriptor.supportsModes.includes('isbn')) {
            return {
              books: [],
              status: {
                sourceId: source.descriptor.id,
                sourceName: source.descriptor.name,
                status: 'skipped',
                count: 0,
                durationMs: 0,
                error: 'Source does not index ISBNs'
              }
            };
          }
          if (parsed.mode === 'identifier' && !source.descriptor.supportsModes.includes('identifier')) {
            return {
              books: [],
              status: {
                sourceId: source.descriptor.id,
                sourceName: source.descriptor.name,
                status: 'skipped',
                count: 0,
                durationMs: 0,
                error: 'Source does not support this identifier'
              }
            };
          }
        }

        const customSkip = source.skipReason?.(parsed);
        if (customSkip) {
          return {
            books: [],
            status: {
              sourceId: source.descriptor.id,
              sourceName: source.descriptor.name,
              status: 'skipped',
              count: 0,
              durationMs: 0,
              error: customSkip
            }
          };
        }

        const sourceStart = Date.now();
        try {
          const books = await source.search(parsed, {
            maxResults,
            signal,
            timeoutMs: this.perSourceTimeoutMs
          });
          return {
            books,
            status: {
              sourceId: source.descriptor.id,
              sourceName: source.descriptor.name,
              status: 'ok',
              count: books.length,
              durationMs: Date.now() - sourceStart
            }
          };
        } catch (err) {
          const isTimeout =
            err instanceof TimeoutError ||
            (err instanceof Error && err.name === 'TimeoutError');
          const msg = err instanceof Error ? err.message : String(err);
          return {
            books: [],
            status: {
              sourceId: source.descriptor.id,
              sourceName: source.descriptor.name,
              status: isTimeout ? 'timeout' : 'error',
              count: 0,
              durationMs: Date.now() - sourceStart,
              error: msg
            }
          };
        }
      })
    );

    const allBooks: BookResult[] = [];
    const sourceStatuses: SourceSearchStatus[] = [];

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        allBooks.push(...outcome.value.books);
        sourceStatuses.push(outcome.value.status);
      }
    }

    const deduped = deduplicateBooks(allBooks);
    const relevant = filterRelevantBooks(deduped, parsed);
    const ranked = rankBooks(relevant, parsed);

    return {
      query: parsed,
      results: ranked,
      sourceStatuses,
      totalRawCount: allBooks.length,
      deduplicatedCount: ranked.length,
      durationMs: Date.now() - startTime
    };
  }

  async inspectBook(book: BookResult, signal?: AbortSignal): Promise<InspectBookResult> {
    let updated: BookResult = { ...book };

    // Resolve dynamic PDF URL (e.g., Internet Archive / Open Library metadata files)
    if (updated.downloadUrlType === 'resolvable') {
      const source = this.registry.get(updated.sourceId);
      if (source?.resolveDownload) {
        try {
          const patch = await source.resolveDownload(updated, signal);
          updated = { ...updated, ...patch };
        } catch (err) {
          return {
            book: updated,
            reachable: false,
            error: err instanceof Error ? err.message : String(err)
          };
        }
      }
    }

    // Probe HEAD for size/reachability when we have a download URL
    if (updated.downloadUrl) {
      const head = await this.http.head(updated.downloadUrl, { timeoutMs: 6000, signal });
      if (head.contentLength && !updated.fileSizeBytes) {
        updated.fileSizeBytes = head.contentLength;
      }
      const isHtml = head.contentType?.toLowerCase().includes('text/html');
      if (head.ok && isHtml && updated.downloadUrlType === 'direct-pdf') {
        // Keep URL so user can open in browser, but flag honestly as landing-page
        updated.downloadUrlType = 'landing-page';
      }
      return {
        book: updated,
        reachable: head.ok,
        statusCode: head.status,
        contentType: head.contentType,
        error: head.error
      };
    }

    return {
      book: updated,
      reachable: false,
      error: 'No direct download link is available for this item.'
    };
  }
}
