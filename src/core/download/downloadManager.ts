import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BookResult, DownloadStartRequest, DownloadTask } from '../../shared/types';
import { sanitizeFilename } from '../../shared/formatters';
import { HttpClient, HttpStatusError } from '../http/httpClient';
import { SourceRegistry } from '../sources/SourceRegistry';

const PDF_MAGIC = Buffer.from('%PDF-');
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const PROGRESS_THROTTLE_MS = 100;

interface ActiveTaskInternal {
  task: DownloadTask;
  request: DownloadStartRequest;
  controller: AbortController;
  partPath?: string;
}

function buildBaseFileName(book: BookResult): string {
  const titlePart = sanitizeFilename(book.title, 85);
  const authorPart = book.authors[0] ? ` - ${sanitizeFilename(book.authors[0], 35)}` : '';
  return `${titlePart}${authorPart}`;
}

function resolveExtension(format?: string, url?: string): 'pdf' | 'epub' {
  const fmt = (format || '').toUpperCase();
  if (fmt === 'EPUB') return 'epub';
  if (url && /\.epub(\?|$|#)/i.test(url)) return 'epub';
  return 'pdf';
}

function resolveUniqueFilePath(
  dir: string,
  baseName: string,
  ext: 'pdf' | 'epub'
): { filePath: string; fileName: string } {
  let candidateName = `${baseName}.${ext}`;
  let candidatePath = path.join(dir, candidateName);
  let counter = 2;
  while (fs.existsSync(candidatePath) || fs.existsSync(`${candidatePath}.part`)) {
    candidateName = `${baseName} (${counter}).${ext}`;
    candidatePath = path.join(dir, candidateName);
    counter++;
  }
  return { filePath: candidatePath, fileName: candidateName };
}

function safeUnlink(filePath?: string): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors on already-removed temp files.
  }
}

export class DownloadManager extends EventEmitter {
  private readonly entries = new Map<string, ActiveTaskInternal>();
  private lastEmitAt = 0;

  constructor(
    private readonly http: HttpClient,
    private readonly registry: SourceRegistry,
    private readonly getDefaultDir: () => string
  ) {
    super();
  }

  getTasks(): DownloadTask[] {
    return Array.from(this.entries.values())
      .map((e) => ({ ...e.task }))
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  private emitUpdated(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastEmitAt < PROGRESS_THROTTLE_MS) {
      return;
    }
    this.lastEmitAt = now;
    this.emit('updated', this.getTasks());
  }

  async startDownload(request: DownloadStartRequest): Promise<DownloadTask> {
    const destinationDir = request.destinationDir || this.getDefaultDir();
    const id = randomUUID();
    const baseName = buildBaseFileName(request.book);
    const initialExt = resolveExtension(request.format || request.book.format, request.customUrl || request.book.downloadUrl);
    const initialFileName = `${baseName}.${initialExt}`;
    const controller = new AbortController();

    const task: DownloadTask = {
      id,
      bookId: request.book.id,
      title: request.book.title,
      authors: request.book.authors,
      sourceName: request.sourceName || request.book.sourceName,
      sourceUrl: request.book.sourceUrl,
      downloadUrl: request.customUrl || request.book.downloadUrl,
      destinationDir,
      fileName: initialFileName,
      status: 'queued',
      downloadedBytes: 0,
      totalBytes: request.book.fileSizeBytes,
      speedBytesPerSec: 0,
      startedAt: Date.now()
    };

    const internal: ActiveTaskInternal = { task, request, controller };
    this.entries.set(id, internal);
    this.emitUpdated(true);

    // Run transfer asynchronously while returning the created task immediately.
    void this.runDownload(internal);
    return { ...task };
  }

  private async runDownload(internal: ActiveTaskInternal): Promise<void> {
    const { task, request, controller } = internal;
    let writeStream: fs.WriteStream | undefined;

    try {
      await fs.promises.mkdir(task.destinationDir, { recursive: true });

      let targetUrl = request.customUrl || request.book.downloadUrl;
      const effectiveType = request.customUrl
        ? request.downloadUrlType ?? 'direct-pdf'
        : request.book.downloadUrlType;

      if ((!targetUrl || effectiveType === 'resolvable') && !request.customUrl) {
        task.status = 'resolving';
        this.emitUpdated(true);

        const source = this.registry.get(request.book.sourceId);
        if (source?.resolveDownload) {
          const patch = await source.resolveDownload(request.book, controller.signal);
          targetUrl = patch.downloadUrl;
          if (patch.fileSizeBytes && !task.totalBytes) {
            task.totalBytes = patch.fileSizeBytes;
          }
          task.downloadUrl = targetUrl;
          if (patch.downloadUrlType === 'landing-page' && targetUrl) {
            throw new Error(
              'No direct PDF file was found for this record. Open the source page in your browser to view available formats.'
            );
          }
        }
      }

      if (controller.signal.aborted) {
        throw new Error('Cancelled');
      }

      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        throw new Error('No valid HTTP/HTTPS PDF download link is available for this book.');
      }

      if (effectiveType === 'landing-page' && !targetUrl.toLowerCase().includes('.pdf')) {
        // Still attempt fetch so server-declared application/pdf redirects work;
        // magic-byte inspection below rejects HTML pages cleanly.
      }

      const ext = resolveExtension(request.format || request.book.format, targetUrl);
      const isEpub = ext === 'epub';
      const magic = isEpub ? ZIP_MAGIC : PDF_MAGIC;
      const formatLabel = isEpub ? 'EPUB' : 'PDF';

      const unique = resolveUniqueFilePath(task.destinationDir, buildBaseFileName(request.book), ext);
      task.filePath = unique.filePath;
      task.fileName = unique.fileName;
      const partPath = `${unique.filePath}.part`;
      internal.partPath = partPath;

      task.status = 'downloading';
      this.emitUpdated(true);

      const response = await this.http.fetchStream(targetUrl, {
        signal: controller.signal,
        headers: {
          Accept: isEpub
            ? 'application/epub+zip, application/octet-stream;q=0.9, */*;q=0.5'
            : 'application/pdf, application/octet-stream;q=0.9, */*;q=0.5'
        }
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const rawLength = response.headers.get('content-length');
      if (rawLength) {
        const parsed = Number(rawLength);
        if (Number.isFinite(parsed) && parsed > 0) {
          task.totalBytes = parsed;
        }
      }

      if (!response.body) {
        throw new Error('Server returned an empty response body.');
      }

      // Guard early when server explicitly declares HTML with no chance of ebook bytes.
      const reader = response.body.getReader();
      let headerBuf = Buffer.alloc(0);
      let fileVerified = false;

      writeStream = fs.createWriteStream(partPath);
      const streamErrorPromise = new Promise<never>((_, reject) => {
        writeStream!.once('error', reject);
      });

      let speedWindowStart = Date.now();
      let speedWindowBytes = 0;

      const writeChunk = async (chunk: Buffer): Promise<void> => {
        if (!writeStream!.write(chunk)) {
          await Promise.race([
            new Promise<void>((resolve) => writeStream!.once('drain', resolve)),
            streamErrorPromise
          ]);
        }
      };

      while (true) {
        if (controller.signal.aborted) {
          await reader.cancel().catch(() => undefined);
          throw new Error('Cancelled');
        }

        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);

        if (!fileVerified) {
          headerBuf = Buffer.concat([headerBuf, chunk]);
          if (headerBuf.length >= magic.length) {
            if (!headerBuf.subarray(0, magic.length).equals(magic)) {
              await reader.cancel().catch(() => undefined);
              if (
                contentType.includes('text/html') ||
                headerBuf.subarray(0, 64).toString('utf8').toLowerCase().includes('<html') ||
                headerBuf.subarray(0, 64).toString('utf8').toLowerCase().includes('<!doctype')
              ) {
                throw new Error(
                  `This link returned a web page instead of a ${formatLabel} file. Use "Open Source Page" to download it manually.`
                );
              }
              throw new Error(
                isEpub
                  ? 'Downloaded content is not a valid EPUB file (missing ZIP/EPUB header).'
                  : 'Downloaded content is not a valid PDF file (missing %PDF- header).'
              );
            }
            fileVerified = true;
            await writeChunk(headerBuf);
            task.downloadedBytes += headerBuf.length;
            speedWindowBytes += headerBuf.length;
            headerBuf = Buffer.alloc(0);
          }
          continue;
        }

        await writeChunk(chunk);
        task.downloadedBytes += chunk.length;
        speedWindowBytes += chunk.length;

        const now = Date.now();
        const elapsed = now - speedWindowStart;
        if (elapsed >= 250) {
          task.speedBytesPerSec = Math.round((speedWindowBytes / elapsed) * 1000);
          speedWindowStart = now;
          speedWindowBytes = 0;
        }
        this.emitUpdated(false);
      }

      if (!fileVerified) {
        if (headerBuf.length === 0) {
          throw new Error('Downloaded file was empty (0 bytes).');
        }
        if (!headerBuf.subarray(0, magic.length).equals(magic)) {
          throw new Error(
            contentType.includes('text/html')
              ? `This link returned a web page instead of a ${formatLabel} file. Use "Open Source Page" to download it manually.`
              : isEpub
                ? 'Downloaded content is not a valid EPUB file (missing ZIP/EPUB header).'
                : 'Downloaded content is not a valid PDF file (missing %PDF- header).'
          );
        }
        await writeChunk(headerBuf);
        task.downloadedBytes += headerBuf.length;
      }

      task.status = 'verifying';
      task.speedBytesPerSec = 0;
      this.emitUpdated(true);

      await new Promise<void>((resolve, reject) => {
        writeStream!.end((err?: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      });
      writeStream = undefined;

      if (controller.signal.aborted) {
        throw new Error('Cancelled');
      }

      const stat = await fs.promises.stat(partPath);
      if (stat.size <= 0) {
        throw new Error('Downloaded PDF file is empty.');
      }

      await fs.promises.rename(partPath, unique.filePath);
      internal.partPath = undefined;

      task.downloadedBytes = stat.size;
      if (!task.totalBytes) task.totalBytes = stat.size;
      task.status = 'completed';
      task.completedAt = Date.now();
      task.error = undefined;
      this.emitUpdated(true);
    } catch (err) {
      if (writeStream) {
        await new Promise<void>((resolve) => writeStream!.close(() => resolve()));
      }
      safeUnlink(internal.partPath);
      internal.partPath = undefined;

      if (controller.signal.aborted || (err instanceof Error && err.message === 'Cancelled')) {
        task.status = 'cancelled';
        task.error = 'Download cancelled';
      } else if (err instanceof HttpStatusError) {
        task.status = 'failed';
        if (err.status === 404) {
          task.error = 'File not found on source server (HTTP 404). Try an alternate source if available.';
        } else if (err.status === 403 || err.status === 401) {
          task.error = `Access denied by source server (HTTP ${err.status}). Open the source page in your browser.`;
        } else {
          task.error = `Server error (HTTP ${err.status}). Please retry or try an alternate source.`;
        }
      } else {
        task.status = 'failed';
        task.error = err instanceof Error ? err.message : String(err);
      }
      task.speedBytesPerSec = 0;
      this.emitUpdated(true);
    }
  }

  cancelDownload(id: string): void {
    const internal = this.entries.get(id);
    if (!internal) return;
    if (
      internal.task.status === 'queued' ||
      internal.task.status === 'resolving' ||
      internal.task.status === 'downloading' ||
      internal.task.status === 'verifying'
    ) {
      internal.controller.abort(new Error('Cancelled'));
    }
  }

  async retryDownload(id: string): Promise<DownloadTask | null> {
    const internal = this.entries.get(id);
    if (!internal) return null;
    if (internal.task.status !== 'failed' && internal.task.status !== 'cancelled') {
      return { ...internal.task };
    }
    const req = internal.request;
    this.entries.delete(id);
    this.emitUpdated(true);
    return this.startDownload(req);
  }

  removeDownload(id: string): void {
    const internal = this.entries.get(id);
    if (!internal) return;
    if (
      internal.task.status === 'queued' ||
      internal.task.status === 'resolving' ||
      internal.task.status === 'downloading' ||
      internal.task.status === 'verifying'
    ) {
      internal.controller.abort(new Error('Cancelled'));
    }
    this.entries.delete(id);
    this.emitUpdated(true);
  }

  clearCompleted(): void {
    for (const [id, internal] of this.entries.entries()) {
      if (internal.task.status === 'completed' || internal.task.status === 'cancelled') {
        this.entries.delete(id);
      }
    }
    this.emitUpdated(true);
  }
}
