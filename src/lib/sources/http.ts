import type { z } from 'zod';
import type { FetchLike } from './types';

export class SourceError extends Error {
  constructor(
    readonly source: string,
    message: string,
    readonly status?: number,
  ) {
    super(`${source}: ${message}`);
    this.name = 'SourceError';
  }
}

const USER_AGENT = 'city-calendar/0.1 (personal event finder)';
const MAX_BODY_BYTES = 5_000_000;
const MAX_REDIRECTS = 5;

export interface RequestOptions {
  accept?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
  /**
   * For URLs the user typed in: refuse loopback, private and link-local hosts, including after
   * redirects, so the server cannot be pointed at its own network.
   */
  publicOnly?: boolean;
}

const PRIVATE_HOST =
  /^(localhost|.*\.localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|\[.*\])$/i;

/** True for http(s) URLs whose host is not obviously private. DNS is not resolved. */
export function isPublicHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (url.username || url.password) return false;
    // `localhost.` resolves like `localhost`, so trailing dots are ignored.
    return !PRIVATE_HOST.test(url.hostname.replace(/\.+$/, ''));
  } catch {
    return false;
  }
}

async function request(
  fetchImpl: FetchLike,
  source: string,
  url: string,
  { accept = '*/*', timeoutMs = 10_000, headers = {}, publicOnly = false }: RequestOptions,
): Promise<string> {
  const signal = AbortSignal.timeout(timeoutMs);
  let current = url;
  let response: Response | undefined;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (publicOnly && !isPublicHttpUrl(current)) {
      throw new SourceError(source, 'only public http(s) addresses are allowed');
    }
    try {
      response = await fetchImpl(current, {
        headers: { Accept: accept, 'User-Agent': USER_AGENT, ...headers },
        signal,
        redirect: publicOnly ? 'manual' : 'follow',
      });
    } catch (error) {
      throw new SourceError(source, `request failed (${(error as Error).message})`);
    }
    const location = response.headers.get('location');
    if (!publicOnly || response.status < 300 || response.status >= 400 || !location) break;
    current = new URL(location, current).toString();
    response = undefined;
  }
  if (!response) throw new SourceError(source, 'too many redirects');
  if (!response.ok) throw new SourceError(source, `HTTP ${response.status}`, response.status);
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) throw new SourceError(source, 'response too large');
  const text = await response.text();
  if (text.length > MAX_BODY_BYTES) throw new SourceError(source, 'response too large');
  return text;
}

/** GETs JSON and validates it, so a changed upstream format fails loudly instead of silently. */
export async function getJson<T extends z.ZodType>(
  fetchImpl: FetchLike,
  source: string,
  url: string,
  schema: T,
  options: RequestOptions = {},
): Promise<z.infer<T>> {
  const text = await request(fetchImpl, source, url, { accept: 'application/json', ...options });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SourceError(source, 'response was not JSON');
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new SourceError(source, `unexpected response shape (${parsed.error.issues[0]?.message})`);
  }
  return parsed.data;
}

export function getText(
  fetchImpl: FetchLike,
  source: string,
  url: string,
  options: RequestOptions = {},
): Promise<string> {
  return request(fetchImpl, source, url, {
    accept: 'text/html,text/calendar;q=0.9,*/*;q=0.8',
    ...options,
  });
}

/** Keeps only http(s) URLs, so feed data can never inject `javascript:` links. */
export function safeUrl(value: unknown, base?: string): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Strips tags and collapses whitespace in feed-provided descriptions. */
export function plainText(value: unknown, max = 2000): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, max) : undefined;
}
