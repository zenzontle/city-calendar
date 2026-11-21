import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FetchLike } from './types';

const DIR = join(process.cwd(), 'src', 'lib', 'sources', 'fixtures');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Host + path prefix → fixture file. The first match wins. */
const ROUTES: [RegExp, string, string][] = [
  [/app\.ticketmaster\.com\/discovery\/v2\/events/, 'ticketmaster-events.json', 'application/json'],
  [/app\.ticketmaster\.com\/discovery\/v2\/venues/, 'ticketmaster-venues.json', 'application/json'],
  [/api\.seatgeek\.com\/2\/events/, 'seatgeek-events.json', 'application/json'],
  [/api\.seatgeek\.com\/2\/venues/, 'seatgeek-venues.json', 'application/json'],
  [/serpapi\.com\/search/, 'serpapi-events.json', 'application/json'],
  [/eventbriteapi\.com\/v3\/organizers/, 'eventbrite-events.json', 'application/json'],
  [/nominatim\.openstreetmap\.org/, 'nominatim.json', 'application/json'],
  [/fixtures\.example\.com\/calendar\.ics/, 'venue-calendar.ics', 'text/calendar'],
  [/fixtures\.example\.com\/events/, 'venue-events.html', 'text/html'],
  [/fixtures\.example\.com\//, 'venue-home.html', 'text/html'],
];

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Fixture files write dates relative to "now" so they never go stale:
 * `{{date:+3}}` → 2026-11-23, `{{ymd:+3}}` → 20261123 and `{{md:+3}}` → "Nov 23" (all UTC).
 */
export function renderFixture(text: string, now: Date): string {
  return text.replace(/\{\{(date|ymd|md):([+-]\d+)\}\}/g, (_, kind: string, offset: string) => {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + Number(offset)),
    );
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    if (kind === 'date') return date;
    if (kind === 'ymd') return date.replace(/-/g, '');
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  });
}

export function readFixture(name: string, now = new Date()): string {
  return renderFixture(readFileSync(join(DIR, name), 'utf8'), now);
}

/** A fetch that answers from recorded responses, for tests and the CI browser run. */
export function fixtureFetch(now: () => Date = () => new Date()): FetchLike {
  return async (input) => {
    const url = String(input);
    const route = ROUTES.find(([pattern]) => pattern.test(url));
    if (!route) return new Response('not found', { status: 404 });
    // Only the first page has results, so paging stops.
    if (/[?&](page=([2-9]|1\d)|start=[1-9])/.test(url) && !/seatgeek/.test(url)) {
      if (/ticketmaster/.test(url)) return Response.json({ page: { totalPages: 1, number: 1 } });
      if (/serpapi/.test(url)) return Response.json({ events_results: [] });
    }
    return new Response(readFixture(route[1], now()), { headers: { 'content-type': route[2] } });
  };
}
