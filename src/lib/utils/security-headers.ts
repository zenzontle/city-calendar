// Browser hardening applied to every route (see next.config.ts).
// Next's inline bootstrap scripts need 'unsafe-inline' unless every page renders dynamically
// with a per-request nonce; the policy still blocks foreign scripts, plugins and framing.
export function contentSecurityPolicy({ development }: { development: boolean }) {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", ...(development ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    // Event images come from many ticketing and venue hosts; map tiles from OpenStreetMap.
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...(development ? ['ws:'] : [])],
    'object-src': ["'none'"],
    'frame-src': ["'none'"],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return serializeCsp(directives);
}

/** Joins CSP directives into a header value; a directive with no sources stands alone. */
export function serializeCsp(directives: Record<string, readonly string[]>): string {
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');
}

export function securityHeaders(options: { development: boolean }) {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(options) },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // Event links go to many sites; send them only the origin.
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(self), payment=(), usb=(), browsing-topics=()',
    },
    // Browsers ignore this over plain HTTP, so local servers are unaffected.
    { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
  ];
}
