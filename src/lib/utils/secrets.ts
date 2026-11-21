/**
 * Constant-time string comparison that runs in any runtime (no node:crypto), so the proxy can
 * use it too. Leaks only the length of `expected`, which is not secret here.
 */
export function safeEqual(actual: string, expected: string): boolean {
  const a = new TextEncoder().encode(actual);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

/** Checks a cron route's `Authorization: Bearer <CRON_SECRET>` header. */
export function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || header === null) return false;
  return safeEqual(header, `Bearer ${secret}`);
}

/** Secrets that guard public URLs must be long enough not to guess. */
export const strongSecret = (value: string | undefined): value is string =>
  typeof value === 'string' && value.length >= 24;
