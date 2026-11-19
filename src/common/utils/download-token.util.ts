import { createHmac, timingSafeEqual } from 'crypto';

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function sign(bookId: string, expires: number, secret: string): string {
  return createHmac('sha256', secret)
    .update(`book-download:${bookId}:${expires}`)
    .digest('hex');
}

/** Creates a signed, expiring token that allows downloading one book's PDF. */
export function createBookDownloadToken(
  bookId: string,
  secret: string,
  ttlMs: number = DEFAULT_TTL_MS,
): string {
  const expires = Date.now() + ttlMs;
  return `${expires}.${sign(bookId, expires, secret)}`;
}

export function verifyBookDownloadToken(
  bookId: string,
  token: string | undefined,
  secret: string,
): boolean {
  if (!token || !secret) return false;
  const [expiresRaw, signature] = token.split('.');
  const expires = Number(expiresRaw);
  if (!signature || !Number.isFinite(expires) || expires < Date.now()) return false;
  const expected = Buffer.from(sign(bookId, expires, secret));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
