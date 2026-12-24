import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DownloadManager } from '../src/core/download/downloadManager';
import { FetchHttpClient } from '../src/core/http/httpClient';
import { SourceRegistry } from '../src/core/sources/SourceRegistry';
import { BookResult, DownloadTask } from '../src/shared/types';

function waitForTerminal(mgr: DownloadManager, taskId: string, timeoutMs = 5000): Promise<DownloadTask> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for download')), timeoutMs);
    const check = (tasks: DownloadTask[]) => {
      const t = tasks.find((x) => x.id === taskId);
      if (t && (t.status === 'completed' || t.status === 'failed' || t.status === 'cancelled')) {
        clearTimeout(timer);
        mgr.off('updated', check);
        resolve(t);
      }
    };
    mgr.on('updated', check);
    check(mgr.getTasks());
  });
}

describe('DownloadManager', () => {
  let server: http.Server;
  let baseUrl = '';
  let tmpDir = '';

  const samplePdf = Buffer.concat([
    Buffer.from('%PDF-1.7\n'),
    Buffer.alloc(32 * 1024, 'A'),
    Buffer.from('\n%%EOF\n')
  ]);
  const sampleEpub = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.alloc(16 * 1024, 'E')
  ]);

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openshelf-dl-test-'));
    server = http.createServer((req, res) => {
      if (req.url === '/valid.pdf') {
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Length': String(samplePdf.length)
        });
        res.end(samplePdf);
      } else if (req.url === '/valid.epub') {
        res.writeHead(200, {
          'Content-Type': 'application/epub+zip',
          'Content-Length': String(sampleEpub.length)
        });
        res.end(sampleEpub);
      } else if (req.url === '/fake-html.pdf') {
        const html = '<!DOCTYPE html><html><body>Login or web page</body></html>';
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(html);
      } else if (req.url === '/slow.pdf') {
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': String(samplePdf.length * 10) });
        res.write(Buffer.from('%PDF-1.7\n'));
        const iv = setInterval(() => {
          if (res.writableEnded) {
            clearInterval(iv);
            return;
          }
          res.write(Buffer.alloc(1024, 'B'));
        }, 50);
        req.on('close', () => clearInterval(iv));
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (addr && typeof addr === 'object') {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeBook(url: string, title = 'Test Book'): BookResult {
    return {
      id: `test:${title}`,
      title,
      authors: ['Ada Lovelace'],
      identifiers: {},
      format: 'PDF',
      sourceId: 'local',
      sourceName: 'Local Test',
      sourceUrl: url,
      downloadUrl: url,
      downloadUrlType: 'direct-pdf',
      alternateSources: []
    };
  }

  it('downloads valid PDF, verifies %PDF-, and increments duplicate filenames', async () => {
    const mgr = new DownloadManager(new FetchHttpClient(), new SourceRegistry(), () => tmpDir);

    const t1 = await mgr.startDownload({ book: makeBook(`${baseUrl}/valid.pdf`, 'Geometry') });
    const done1 = await waitForTerminal(mgr, t1.id);
    expect(done1.status).toBe('completed');
    expect(done1.filePath && fs.existsSync(done1.filePath)).toBe(true);
    expect(done1.downloadedBytes).toBe(samplePdf.length);

    const t2 = await mgr.startDownload({ book: makeBook(`${baseUrl}/valid.pdf`, 'Geometry') });
    const done2 = await waitForTerminal(mgr, t2.id);
    expect(done2.status).toBe('completed');
    expect(done2.fileName).toContain('(2).pdf');
  });

  it('rejects HTML disguised as a PDF and deletes the .part file', async () => {
    const mgr = new DownloadManager(new FetchHttpClient(), new SourceRegistry(), () => tmpDir);
    const t = await mgr.startDownload({ book: makeBook(`${baseUrl}/fake-html.pdf`, 'Disguised HTML') });
    const done = await waitForTerminal(mgr, t.id);
    expect(done.status).toBe('failed');
    expect(done.error?.toLowerCase()).toContain('web page');
    expect(done.filePath && fs.existsSync(`${done.filePath}.part`)).toBe(false);
    expect(done.filePath && fs.existsSync(done.filePath)).toBe(false);
  });

  it('handles HTTP 404 gracefully', async () => {
    const mgr = new DownloadManager(new FetchHttpClient(), new SourceRegistry(), () => tmpDir);
    const t = await mgr.startDownload({ book: makeBook(`${baseUrl}/missing.pdf`, 'Missing File') });
    const done = await waitForTerminal(mgr, t.id);
    expect(done.status).toBe('failed');
    expect(done.error).toContain('404');
  });

  it('cancels an active download and cleans up the .part file', async () => {
    const mgr = new DownloadManager(new FetchHttpClient(), new SourceRegistry(), () => tmpDir);
    const t = await mgr.startDownload({ book: makeBook(`${baseUrl}/slow.pdf`, 'Slow Stream') });
    await new Promise((r) => setTimeout(r, 120));
    mgr.cancelDownload(t.id);
    const done = await waitForTerminal(mgr, t.id);
    expect(done.status).toBe('cancelled');
    expect(done.filePath && fs.existsSync(`${done.filePath}.part`)).toBe(false);
  });

  it('downloads valid EPUB, verifies ZIP magic bytes, and saves with .epub extension', async () => {
    const mgr = new DownloadManager(new FetchHttpClient(), new SourceRegistry(), () => tmpDir);
    const book: BookResult = {
      ...makeBook(`${baseUrl}/valid.epub`, 'Classic Novel'),
      format: 'EPUB'
    };
    const t = await mgr.startDownload({ book });
    const done = await waitForTerminal(mgr, t.id);
    expect(done.status).toBe('completed');
    expect(done.fileName.endsWith('.epub')).toBe(true);
    expect(done.downloadedBytes).toBe(sampleEpub.length);
  });
});
