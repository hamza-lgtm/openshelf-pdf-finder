import { describe, expect, it } from 'vitest';
import { HttpClient, TimeoutError } from '../src/core/http/httpClient';
import { SearchOrchestrator } from '../src/core/search/searchOrchestrator';
import { BookSource } from '../src/core/sources/BookSource';
import { SourceRegistry } from '../src/core/sources/SourceRegistry';

const dummyHttp: HttpClient = {
  getJson: async () => ({}) as never,
  getText: async () => '',
  head: async (url) => ({ ok: true, status: 200, url, contentType: 'application/pdf', contentLength: 4096 }),
  fetchStream: async () => {
    throw new Error('Unused');
  }
};

describe('SearchOrchestrator', () => {
  it('fans out concurrently and isolates failing or timing-out sources', async () => {
    const registry = new SourceRegistry();

    const goodSource: BookSource = {
      descriptor: {
        id: 'good',
        name: 'Good Source',
        description: '',
        homepage: 'https://good.example',
        licenseSummary: 'CC-BY',
        defaultEnabled: true,
        supportsModes: ['all', 'title', 'author', 'isbn', 'identifier']
      },
      search: async () => [
        {
          id: 'good:1',
          title: 'Working Book',
          authors: ['Author A'],
          identifiers: {},
          format: 'PDF',
          sourceId: 'good',
          sourceName: 'Good Source',
          sourceUrl: 'https://good.example/1',
          downloadUrl: 'https://good.example/1.pdf',
          downloadUrlType: 'direct-pdf',
          alternateSources: []
        }
      ]
    };

    const failSource: BookSource = {
      descriptor: {
        id: 'fail',
        name: 'Fail Source',
        description: '',
        homepage: 'https://fail.example',
        licenseSummary: 'CC-BY',
        defaultEnabled: true,
        supportsModes: ['all']
      },
      search: async () => {
        throw new Error('HTTP 503');
      }
    };

    const timeoutSource: BookSource = {
      descriptor: {
        id: 'slow',
        name: 'Slow Source',
        description: '',
        homepage: 'https://slow.example',
        licenseSummary: 'CC-BY',
        defaultEnabled: true,
        supportsModes: ['all']
      },
      search: async () => {
        throw new TimeoutError('Request timed out');
      }
    };

    registry.register(goodSource);
    registry.register(failSource);
    registry.register(timeoutSource);

    const orch = new SearchOrchestrator(registry, dummyHttp);
    const res = await orch.search({ raw: 'working', mode: 'all' });

    expect(res.results).toHaveLength(1);
    expect(res.sourceStatuses.find((s) => s.sourceId === 'good')?.status).toBe('ok');
    expect(res.sourceStatuses.find((s) => s.sourceId === 'fail')?.status).toBe('error');
    expect(res.sourceStatuses.find((s) => s.sourceId === 'slow')?.status).toBe('timeout');

    const inspected = await orch.inspectBook(res.results[0]);
    expect(inspected.reachable).toBe(true);
    expect(inspected.book.fileSizeBytes).toBe(4096);
  });
});
