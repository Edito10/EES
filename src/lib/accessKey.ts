// Cryptographically random access key & special login code utilities (Web Crypto API)

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // omits ambiguous 0/O/1/I

export const PRIMARY_OWNER_EMAIL = 'edwardboateng989@gmail.com';

export function generateAccessKey(): string {
  const randomBytes = new Uint8Array(12);
  crypto.getRandomValues(randomBytes);
  const chars = Array.from(randomBytes, (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]);
  return `EE-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function normalizeAccessKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function getAccessKeyHint(key: string): string {
  const normalized = normalizeAccessKey(key);
  const tail = normalized.slice(-4);
  return `EE-••••-••••-${tail}`;
}

export async function hashAccessKey(rawKey: string, saltUid: string): Promise<string> {
  const normalized = normalizeAccessKey(rawKey);
  const encoder = new TextEncoder();
  const data = encoder.encode(`${saltUid}:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// --- Special Login Pass Helpers ---

export function generateSpecialLoginCode(prefix = 'EES'): string {
  const safePrefix = prefix.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 5) || 'EES';
  const randomBytes = new Uint8Array(12);
  crypto.getRandomValues(randomBytes);
  const chars = Array.from(randomBytes, (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]);
  return `${safePrefix}-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function normalizeSpecialCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function getSpecialCodeHint(code: string): string {
  const norm = normalizeSpecialCode(code);
  const parts = norm.split('-').filter(Boolean);
  const prefix = parts[0]?.slice(0, 5) || 'EES';
  const tail = norm.replace(/-/g, '').slice(-4) || 'XXXX';
  return `${prefix}-••••-${tail}`.slice(0, 32);
}

/** Deterministic SHA-256 hash used as the Firestore document ID under /specialLogins/{codeHash}. */
export async function hashSpecialLoginCode(rawCode: string): Promise<string> {
  const normalized = normalizeSpecialCode(rawCode);
  const encoder = new TextEncoder();
  const data = encoder.encode(`edwards-escale-special-v1:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getDeviceSummary(): string {
  if (typeof navigator === 'undefined') return 'Unknown device';
  const ua = navigator.userAgent || '';
  let browser = 'Browser';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Chrome\//.test(ua) && !/Chromium\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';

  let os = 'Web';
  if (/Windows/.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  return `${browser} · ${os}`.slice(0, 80);
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${trimmed.replace(/"/g, '""')}"`;
}
