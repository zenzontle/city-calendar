/** Short stable hash (FNV-1a, 32-bit, hex) for building ids from event fields. */
export function stableHash(...parts: (string | number | undefined)[]): string {
  let hash = 0x811c9dc5;
  const text = parts.map((p) => String(p ?? '')).join('\u0000');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Random URL-safe id. */
export const randomId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
