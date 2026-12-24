export interface HttpRequestOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  redirect?: 'follow' | 'error' | 'manual';
}

export interface HeadResult {
  ok: boolean;
  status: number;
  url: string;
  contentType?: string;
  contentLength?: number;
  error?: string;
}

export interface HttpClient {
  getJson<T>(url: string, opts?: HttpRequestOptions): Promise<T>;
  getText(url: string, opts?: HttpRequestOptions): Promise<string>;
  head(url: string, opts?: HttpRequestOptions): Promise<HeadResult>;
  fetchStream(url: string, opts?: HttpRequestOptions): Promise<Response>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_USER_AGENT = 'OpenShelfPDFFinder/1.0 (+https://github.com/openshelf/pdf-finder)';

function combineSignals(timeoutMs: number | undefined, external?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
  didTimeout: () => boolean;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onExternalAbort = () => {
    controller.abort(external?.reason ?? new Error('Aborted'));
  };

  if (external) {
    if (external.aborted) {
      controller.abort(external.reason ?? new Error('Aborted'));
    } else {
      external.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  if (timeoutMs && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      if (external) external.removeEventListener('abort', onExternalAbort);
    }
  };
}

export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

export class HttpStatusError extends Error {
  readonly status: number;
  readonly url: string;
  constructor(status: number, statusText: string, url: string) {
    super(`HTTP ${status}${statusText ? ` ${statusText}` : ''} for ${url}`);
    this.name = 'HttpStatusError';
    this.status = status;
    this.url = url;
  }
}

export class FetchHttpClient implements HttpClient {
  private readonly fetchFn: FetchLike;
  private readonly userAgent: string;

  constructor(fetchFn?: FetchLike, userAgent = DEFAULT_USER_AGENT) {
    this.fetchFn = fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.userAgent = userAgent;
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      'User-Agent': this.userAgent,
      ...extra
    };
  }

  async getJson<T>(url: string, opts: HttpRequestOptions = {}): Promise<T> {
    const { signal, cleanup, didTimeout } = combineSignals(opts.timeoutMs ?? 12000, opts.signal);
    try {
      const res = await this.fetchFn(url, {
        method: 'GET',
        headers: this.buildHeaders({ Accept: 'application/json', ...opts.headers }),
        signal,
        redirect: opts.redirect ?? 'follow'
      });
      if (!res.ok) {
        throw new HttpStatusError(res.status, res.statusText, url);
      }
      return (await res.json()) as T;
    } catch (err) {
      if (didTimeout()) {
        throw new TimeoutError(`Timed out fetching ${url}`);
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  async getText(url: string, opts: HttpRequestOptions = {}): Promise<string> {
    const { signal, cleanup, didTimeout } = combineSignals(opts.timeoutMs ?? 12000, opts.signal);
    try {
      const res = await this.fetchFn(url, {
        method: 'GET',
        headers: this.buildHeaders(opts.headers),
        signal,
        redirect: opts.redirect ?? 'follow'
      });
      if (!res.ok) {
        throw new HttpStatusError(res.status, res.statusText, url);
      }
      return await res.text();
    } catch (err) {
      if (didTimeout()) {
        throw new TimeoutError(`Timed out fetching ${url}`);
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  async head(url: string, opts: HttpRequestOptions = {}): Promise<HeadResult> {
    const { signal, cleanup, didTimeout } = combineSignals(opts.timeoutMs ?? 6000, opts.signal);
    try {
      let res = await this.fetchFn(url, {
        method: 'HEAD',
        headers: this.buildHeaders(opts.headers),
        signal,
        redirect: 'follow'
      });
      // Some repositories reject HEAD with 405/403; fall back to a 1-byte Range GET.
      if (res.status === 405 || res.status === 501) {
        res = await this.fetchFn(url, {
          method: 'GET',
          headers: this.buildHeaders({ Range: 'bytes=0-0', ...opts.headers }),
          signal,
          redirect: 'follow'
        });
      }
      const rawLen = res.headers.get('content-length');
      const rangeHeader = res.headers.get('content-range');
      let contentLength: number | undefined;
      if (rangeHeader) {
        const m = rangeHeader.match(/\/(\d+)$/);
        if (m) contentLength = Number(m[1]);
      }
      if (contentLength === undefined && rawLen) {
        const parsed = Number(rawLen);
        if (Number.isFinite(parsed) && parsed > 0) contentLength = parsed;
      }
      return {
        ok: res.ok,
        status: res.status,
        url: res.url || url,
        contentType: res.headers.get('content-type') || undefined,
        contentLength
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        url,
        error: didTimeout() ? 'HEAD check timed out' : err instanceof Error ? err.message : String(err)
      };
    } finally {
      cleanup();
    }
  }

  async fetchStream(url: string, opts: HttpRequestOptions = {}): Promise<Response> {
    const { signal, cleanup, didTimeout } = combineSignals(opts.timeoutMs, opts.signal);
    try {
      const res = await this.fetchFn(url, {
        method: 'GET',
        headers: this.buildHeaders(opts.headers),
        signal,
        redirect: opts.redirect ?? 'follow'
      });
      if (!res.ok) {
        throw new HttpStatusError(res.status, res.statusText, url);
      }
      return res;
    } catch (err) {
      cleanup();
      if (didTimeout()) {
        throw new TimeoutError(`Timed out connecting to ${url}`);
      }
      throw err;
    }
  }
}
