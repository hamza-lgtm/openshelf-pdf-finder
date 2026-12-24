import { HttpClient } from '../http/httpClient';

export interface IaFileEntry {
  name?: string;
  format?: string;
  size?: string | number;
  source?: string;
  private?: string | boolean;
}

export interface IaResolvedPdf {
  downloadUrl: string;
  fileName: string;
  fileSizeBytes?: number;
}

interface CacheEntry {
  expiresAt: number;
  value: IaResolvedPdf | null;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const BLOCKED_NAME_RE = /(_encrypted|_lcp|_drm|_text\.pdf$)/i;

export class IaMetadataResolver {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly http: HttpClient) {}

  async resolveBestPdf(iaId: string, signal?: AbortSignal): Promise<IaResolvedPdf | null> {
    const key = iaId.trim();
    if (!key) return null;

    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const url = `https://archive.org/metadata/${encodeURIComponent(key)}/files`;
    const data = await this.http.getJson<{ result?: IaFileEntry[] }>(url, {
      timeoutMs: 10000,
      signal
    });

    const files = Array.isArray(data.result) ? data.result : [];
    const candidates = files.filter((f) => {
      if (!f.name) return false;
      if (f.private === 'true' || f.private === true) return false;
      const lower = f.name.toLowerCase();
      if (!lower.endsWith('.pdf')) return false;
      if (BLOCKED_NAME_RE.test(lower)) return false;
      return true;
    });

    if (candidates.length === 0) {
      this.cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value: null });
      return null;
    }

    // Prefer original / Text PDF over derived image PDFs, then prefer reasonable non-tiny files.
    candidates.sort((a, b) => {
      const score = (f: IaFileEntry) => {
        let s = 0;
        const fmt = (f.format || '').toLowerCase();
        if (f.source === 'original') s += 30;
        if (fmt.includes('text pdf')) s += 20;
        else if (fmt === 'pdf') s += 15;
        else if (fmt.includes('additional')) s += 5;
        if ((f.name || '').toLowerCase().includes('_bw')) s -= 15;
        return s;
      };
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      const sizeA = Number(a.size) || 0;
      const sizeB = Number(b.size) || 0;
      return sizeB - sizeA;
    });

    const best = candidates[0];
    const fileName = best.name!;
    const rawSize = best.size !== undefined ? Number(best.size) : NaN;
    const encodedPath = fileName
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    const resolved: IaResolvedPdf = {
      downloadUrl: `https://archive.org/download/${encodeURIComponent(key)}/${encodedPath}`,
      fileName,
      fileSizeBytes: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : undefined
    };

    this.cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value: resolved });
    return resolved;
  }
}
