import { BookResult, ParsedQuery, SourceDescriptor } from '../../shared/types';
import { parseYear } from '../../shared/formatters';
import { HttpClient } from '../http/httpClient';
import { BookSource, SourceSearchOptions } from './BookSource';

interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description?: string | null;
  stargazers_count?: number;
  topics?: string[];
  owner?: { login?: string };
  license?: { spdx_id?: string | null } | null;
  updated_at?: string;
  created_at?: string;
  language?: string | null;
}

interface GitHubSearchResponse {
  items?: GitHubRepo[];
}

interface GitHubContentItem {
  name: string;
  type: 'file' | 'dir' | string;
  size?: number;
  download_url?: string | null;
}

interface GitHubRelease {
  assets?: Array<{
    name: string;
    size?: number;
    browser_download_url?: string;
  }>;
}

const BOOK_KEYWORD_RE = /\b(book|handbook|guide|textbook|ebook|e-book|manual|primer|whitepaper|playbook)\b/i;
const FILLER_TOKENS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'by', 'with', 'from',
  'hands', 'guide', 'book', 'handbook', 'edition', 'practical', 'complete', 'introduction'
]);
const NON_ENGLISH_HINT_RE = /(_zh|_cn|_ja|_jp|_ko|_ru|中文|手册|实战|指南)/i;
const CACHE_TTL_MS = 15 * 60 * 1000;

interface ResolvedRepoPdf {
  downloadUrl?: string;
  downloadUrlType: 'direct-pdf' | 'landing-page';
  fileSizeBytes?: number;
  coverUrl?: string;
}

function pickBestPdf(items: Array<{ name: string; size?: number; url?: string | null }>): {
  name: string;
  size?: number;
  url: string;
} | null {
  const pdfs = items.filter(
    (f): f is { name: string; size?: number; url: string } =>
      Boolean(f.url) && f.name.toLowerCase().endsWith('.pdf')
  );
  if (pdfs.length === 0) return null;

  pdfs.sort((a, b) => {
    const score = (f: { name: string; size?: number }) => {
      let s = 0;
      const low = f.name.toLowerCase();
      if (/_en\.pdf$|[-_]en[-_.]|english/.test(low)) s += 40;
      if (NON_ENGLISH_HINT_RE.test(f.name)) s -= 30;
      if (/^[\x20-\x7e]+$/.test(f.name)) s += 15;
      if (/handbook|guide|book|textbook/i.test(low)) s += 10;
      return s;
    };
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return (b.size ?? 0) - (a.size ?? 0);
  });

  return pdfs[0];
}

function pickCover(items: GitHubContentItem[]): string | undefined {
  const img = items.find(
    (f) =>
      f.type === 'file' &&
      f.download_url &&
      /^cover.*\.(png|jpe?g|webp)$/i.test(f.name)
  );
  return img?.download_url || undefined;
}

export class GitHubBooksSource implements BookSource {
  readonly descriptor: SourceDescriptor = {
    id: 'github-books',
    name: 'GitHub Open Books',
    description: 'Open-source engineering handbooks, AI/ML guides, and textbooks hosted on GitHub with PDF builds.',
    homepage: 'https://github.com',
    licenseSummary: 'Open Source (MIT / Apache / CC)',
    defaultEnabled: true,
    supportsModes: ['all', 'title', 'author']
  };

  private readonly resolveCache = new Map<string, { expiresAt: number; value: ResolvedRepoPdf }>();

  constructor(
    private readonly http: HttpClient,
    private readonly getToken: () => string = () => ''
  ) {}

  private headers(): Record<string, string> {
    const token = this.getToken().trim();
    const h: Record<string, string> = {
      Accept: 'application/vnd.github+json'
    };
    if (token) {
      h.Authorization = `Bearer ${token}`;
    }
    return h;
  }

  private async runSearch(
    q: string,
    maxResults: number,
    options: SourceSearchOptions
  ): Promise<GitHubRepo[]> {
    const params = new URLSearchParams({
      q,
      sort: 'stars',
      per_page: String(Math.min(Math.max(maxResults * 2, 10), 30))
    });
    const url = `https://api.github.com/search/repositories?${params.toString()}`;
    const data = await this.http.getJson<GitHubSearchResponse>(url, {
      timeoutMs: options.timeoutMs ?? 12000,
      signal: options.signal,
      headers: this.headers()
    });
    return data.items ?? [];
  }

  async search(query: ParsedQuery, options: SourceSearchOptions): Promise<BookResult[]> {
    const baseText = (query.titleHint || query.cleanQuery || query.trimmed).trim();
    if (!baseText) return [];

    const coreTokens = baseText
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !FILLER_TOKENS.has(t));

    const suffix = '(book OR handbook OR textbook OR ebook OR guide) in:name,description,topics';
    const primaryQuery =
      query.mode === 'author'
        ? `"${baseText}" ${suffix}`
        : `${baseText} ${suffix}`;

    let repos = await this.runSearch(primaryQuery, options.maxResults, options);

    // If a long title query returns 0 repos, retry once with the top distinctive tokens
    // so e.g. "Forward Deployed Engineering: A Hands-On Guide" still finds FDE handbooks.
    if (repos.length === 0 && query.mode !== 'author' && coreTokens.length >= 2) {
      const shortened = coreTokens.slice(0, 3).join(' ');
      if (shortened.toLowerCase() !== baseText.toLowerCase()) {
        repos = await this.runSearch(`${shortened} ${suffix}`, options.maxResults, options);
      }
    }

    const filtered = repos.filter((repo) => {
      const text = `${repo.name} ${repo.description ?? ''} ${(repo.topics ?? []).join(' ')}`;
      return BOOK_KEYWORD_RE.test(text);
    });

    return filtered.slice(0, options.maxResults).map((repo): BookResult => ({
      id: `github:${repo.full_name}`,
      title: repo.name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      authors: repo.owner?.login ? [repo.owner.login] : [],
      coverUrl: undefined,
      identifiers: { githubRepo: repo.full_name },
      publishedYear: parseYear(repo.updated_at || repo.created_at),
      format: 'PDF',
      fileSizeBytes: undefined,
      sourceId: this.descriptor.id,
      sourceName: this.descriptor.name,
      sourceUrl: repo.html_url,
      downloadUrl: undefined,
      downloadUrlType: 'resolvable',
      license: repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
        ? repo.license.spdx_id
        : 'Open Source',
      description: repo.description || `Open-source repository ${repo.full_name} (★${repo.stargazers_count ?? 0}).`,
      language: undefined,
      alternateSources: []
    }));
  }

  async resolveDownload(book: BookResult, signal?: AbortSignal): Promise<Partial<BookResult>> {
    const repo = book.identifiers.githubRepo;
    if (!repo) {
      return { downloadUrl: book.sourceUrl, downloadUrlType: 'landing-page' };
    }

    const cached = this.resolveCache.get(repo);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    let rootItems: GitHubContentItem[] = [];
    try {
      rootItems = await this.http.getJson<GitHubContentItem[]>(
        `https://api.github.com/repos/${repo}/contents`,
        { timeoutMs: 10000, signal, headers: this.headers() }
      );
      if (!Array.isArray(rootItems)) rootItems = [];
    } catch {
      rootItems = [];
    }

    const coverUrl = pickCover(rootItems);
    let best = pickBestPdf(
      rootItems
        .filter((f) => f.type === 'file')
        .map((f) => ({ name: f.name, size: f.size, url: f.download_url }))
    );

    // Fallback 1: check latest GitHub Release assets
    if (!best) {
      try {
        const rel = await this.http.getJson<GitHubRelease>(
          `https://api.github.com/repos/${repo}/releases/latest`,
          { timeoutMs: 8000, signal, headers: this.headers() }
        );
        best = pickBestPdf(
          (rel.assets ?? []).map((a) => ({
            name: a.name,
            size: a.size,
            url: a.browser_download_url
          }))
        );
      } catch {
        // No latest release; continue to subfolder check.
      }
    }

    // Fallback 2: check common output folders (pdf/, docs/, book/, dist/)
    if (!best) {
      const subDirs = rootItems
        .filter((f) => f.type === 'dir' && /^(pdf|docs|book|books|dist|releases?|output)$/i.test(f.name))
        .slice(0, 2);

      for (const dir of subDirs) {
        try {
          const children = await this.http.getJson<GitHubContentItem[]>(
            `https://api.github.com/repos/${repo}/contents/${encodeURIComponent(dir.name)}`,
            { timeoutMs: 8000, signal, headers: this.headers() }
          );
          if (Array.isArray(children)) {
            best = pickBestPdf(
              children
                .filter((f) => f.type === 'file')
                .map((f) => ({ name: f.name, size: f.size, url: f.download_url }))
            );
            if (best) break;
          }
        } catch {
          // Ignore subfolder errors.
        }
      }
    }

    const resolved: ResolvedRepoPdf = best
      ? {
          downloadUrl: best.url,
          downloadUrlType: 'direct-pdf',
          fileSizeBytes: best.size && best.size > 0 ? best.size : undefined,
          coverUrl
        }
      : {
          downloadUrl: book.sourceUrl,
          downloadUrlType: 'landing-page',
          coverUrl
        };

    this.resolveCache.set(repo, { expiresAt: Date.now() + CACHE_TTL_MS, value: resolved });
    return resolved;
  }
}
