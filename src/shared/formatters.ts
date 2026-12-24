export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) {
    return 'Unknown size';
  }
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 10 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  return `${formatBytes(bytesPerSec)}/s`;
}

const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeFilename(name: string, maxLen = 120): string {
  let clean = name
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');

  if (!clean) clean = 'book';
  if (clean.length > maxLen) {
    clean = clean.slice(0, maxLen).trim().replace(/[. ]+$/g, '');
  }
  if (RESERVED_WINDOWS_NAMES.test(clean)) {
    clean = `_${clean}`;
  }
  return clean;
}

export function normalizeIsbn(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9X]/g, '');
}

export function isValidIsbn10(raw: string): boolean {
  const s = normalizeIsbn(raw);
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const val = s[i] === 'X' ? 10 : Number(s[i]);
    sum += val * (10 - i);
  }
  return sum % 11 === 0;
}

export function isValidIsbn13(raw: string): boolean {
  const s = normalizeIsbn(raw);
  if (!/^(978|979)\d{10}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}

export function isbn10To13(raw: string): string | undefined {
  const s = normalizeIsbn(raw);
  if (!isValidIsbn10(s)) return undefined;
  const body = `978${s.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${body}${check}`;
}

export function isbn13To10(raw: string): string | undefined {
  const s = normalizeIsbn(raw);
  if (!isValidIsbn13(s) || !s.startsWith('978')) return undefined;
  const body = s.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(body[i]) * (10 - i);
  }
  const rem = (11 - (sum % 11)) % 11;
  const check = rem === 10 ? 'X' : String(rem);
  return `${body}${check}`;
}

export function normalizeDoi(raw: string): string | undefined {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();
  if (/^10\.\d{4,9}\/\S+$/i.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  return undefined;
}

export function parseYear(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1000 && value <= 2100) {
    return Math.floor(value);
  }
  if (typeof value === 'string') {
    const m = value.match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
    if (m) return Number(m[1]);
  }
  return undefined;
}

export function stripHtml(raw?: string): string | undefined {
  if (!raw) return undefined;
  const text = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return text || undefined;
}
