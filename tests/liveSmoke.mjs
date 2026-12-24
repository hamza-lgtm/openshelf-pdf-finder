import dns from 'node:dns';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}

const require = createRequire(import.meta.url);
const { FetchHttpClient } = require('../dist-electron/core/http/httpClient.js');
const { createDefaultSourceRegistry } = require('../dist-electron/core/sources/index.js');
const { SearchOrchestrator } = require('../dist-electron/core/search/searchOrchestrator.js');
const { DownloadManager } = require('../dist-electron/core/download/downloadManager.js');

async function main() {
  const http = new FetchHttpClient();
  const registry = createDefaultSourceRegistry(http);
  const orchestrator = new SearchOrchestrator(registry, http, {
    perSourceTimeoutMs: 12000,
    defaultMaxResults: 6
  });

  const queries = [
    { raw: 'Calculus', mode: 'all' },
    { raw: 'Pride and Prejudice', mode: 'title' }
  ];

  let candidateToDownload = null;

  for (const q of queries) {
    console.log(`\n=== Live Search: "${q.raw}" (mode=${q.mode}) ===`);
    const res = await orchestrator.search(q);
    console.log(
      `Raw: ${res.totalRawCount}, Deduped: ${res.deduplicatedCount}, Time: ${res.durationMs}ms`
    );
    for (const s of res.sourceStatuses) {
      console.log(
        `  [${s.status.toUpperCase()}] ${s.sourceName}: ${s.count} hits (${s.durationMs}ms)${s.error ? ` - ${s.error}` : ''}`
      );
    }
    const okCount = res.sourceStatuses.filter((s) => s.status === 'ok' && s.count > 0).length;
    console.log(`Active sources with results: ${okCount}`);

    if (!candidateToDownload) {
      // Pick a small, fast direct-PDF result (prefer Zenodo/arXiv/OpenStax)
      candidateToDownload = res.results.find(
        (b) =>
          b.downloadUrlType === 'direct-pdf' &&
          b.downloadUrl &&
          (b.sourceId === 'arxiv' ||
            (b.sourceId === 'zenodo' && b.fileSizeBytes && b.fileSizeBytes < 8_000_000) ||
            b.sourceId === 'openstax')
      );
      if (!candidateToDownload) {
        candidateToDownload = res.results.find(
          (b) => b.downloadUrlType === 'direct-pdf' && b.downloadUrl
        );
      }
    }
  }

  if (!candidateToDownload) {
    throw new Error('No direct-PDF candidate found during live smoke test.');
  }

  console.log(`\n=== Live Download Test ===`);
  console.log(`Selected: "${candidateToDownload.title}" from ${candidateToDownload.sourceName}`);
  console.log(`URL: ${candidateToDownload.downloadUrl}`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openshelf-live-'));
  const dm = new DownloadManager(http, registry, () => tmpDir);

  try {
    const task = await dm.startDownload({ book: candidateToDownload, destinationDir: tmpDir });
    const finalTask = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Live download timed out')), 60000);
      const listener = (tasks) => {
        const cur = tasks.find((t) => t.id === task.id);
        if (cur && (cur.status === 'completed' || cur.status === 'failed' || cur.status === 'cancelled')) {
          clearTimeout(timeout);
          dm.off('updated', listener);
          resolve(cur);
        }
      };
      dm.on('updated', listener);
    });

    if (finalTask.status !== 'completed' || !finalTask.filePath) {
      throw new Error(`Download did not complete: status=${finalTask.status}, error=${finalTask.error}`);
    }

    const buf = fs.readFileSync(finalTask.filePath);
    const header = buf.subarray(0, 5).toString('ascii');
    console.log(`Downloaded: ${finalTask.fileName} (${buf.length} bytes), header="${header}"`);
    if (header !== '%PDF-' || buf.length < 10_000) {
      throw new Error(`Invalid PDF downloaded: header=${header}, size=${buf.length}`);
    }
    console.log('LIVE SMOKE TEST PASSED');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('LIVE SMOKE TEST FAILED:', err);
  process.exit(1);
});
