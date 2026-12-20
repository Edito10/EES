// Cryptographically random personal access key utilities (browser Web Crypto API)

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // omits ambiguous 0/O/1/I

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
