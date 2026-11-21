import { categorize } from '@/lib/events/categories';
import type { NormalizedEvent } from '@/lib/events/model';
import { isValidPoint } from '@/lib/geo';
import { stableHash } from '@/lib/hash';
import { endedBefore, parseSourceDateTime } from '@/lib/time';
import { getText, plainText, safeUrl } from './http';
import type { FetchLike, SourceResult, VenueFeedSource, VenueQuery } from './types';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() || undefined : undefined;

function types(node: Json): string[] {
  return asArray(node['@type']).filter((t): t is string => typeof t === 'string');
}

/** schema.org Event and its subtypes (MusicEvent, TheaterEvent, Festival, ...). */
const isEventType = (type: string) => /Event$|^Festival$/.test(type.replace(/^.*[/:]/, ''));

/** Every JSON-LD node in the page, flattening arrays and `@graph`. */
export function jsonLdNodes(html: string): Json[] {
  const nodes: Json[] = [];
  const pattern =
    /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    let data: unknown;
    try {
      data = JSON.parse(match[1].trim());
    } catch {
      continue;
    }
    const queue = asArray(data);
    while (queue.length) {
      const node = queue.shift();
      if (!isObject(node)) continue;
      nodes.push(node);
      queue.push(...asArray(node['@graph']));
      if (isObject(node.mainEntity)) queue.push(node.mainEntity);
      // Event listings are often an ItemList of ListItems wrapping each event.
      for (const item of asArray(node.itemListElement)) {
        if (isObject(item)) queue.push(isObject(item.item) ? item.item : item);
      }
    }
  }
  return nodes;
}

export const pageHasJsonLdEvents = (html: string) =>
  jsonLdNodes(html).some((node) => types(node).some(isEventType));

function address(value: unknown): string | undefined {
  if (typeof value === 'string') return plainText(value, 300);
  if (!isObject(value)) return undefined;
  const parts = [value.streetAddress, value.addressLocality, value.addressRegion]
    .map(text)
    .filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
}

function image(value: unknown, base: string): string | undefined {
  for (const item of asArray(value)) {
    const url = safeUrl(isObject(item) ? item.url : item, base);
    if (url) return url;
  }
  return undefined;
}

function price(offers: unknown): { min?: number; max?: number; currency?: string } {
  const prices: number[] = [];
  let currency: string | undefined;
  for (const offer of asArray(offers)) {
    if (!isObject(offer)) continue;
    for (const key of ['price', 'lowPrice', 'highPrice']) {
      const n = Number(String(offer[key] ?? '').replace(/[^0-9.]/g, ''));
      if (offer[key] !== undefined && offer[key] !== '' && Number.isFinite(n)) prices.push(n);
    }
    const code = text(offer.priceCurrency);
    if (code && /^[A-Za-z]{3}$/.test(code)) currency ??= code.toUpperCase();
  }
  return prices.length ? { min: Math.min(...prices), max: Math.max(...prices), currency } : {};
}

export interface JsonLdContext {
  pageUrl: string;
  timezone: string;
  from: Date;
  to: Date;
  venue: { name: string; address?: string; lat?: number; lon?: number };
}

export function parseJsonLdEvents(html: string, ctx: JsonLdContext): NormalizedEvent[] {
  const events: NormalizedEvent[] = [];
  const seen = new Set<string>();
  for (const node of jsonLdNodes(html)) {
    const nodeTypes = types(node);
    if (!nodeTypes.some(isEventType)) continue;
    const title = plainText(node.name, 300);
    const startRaw = text(node.startDate);
    if (!title || !startRaw) continue;
    if (/Cancelled|Postponed/i.test(String(node.eventStatus ?? ''))) continue;
    const allDay = /^\d{4}-\d{2}-\d{2}$/.test(startRaw);
    const start = parseSourceDateTime(startRaw, ctx.timezone);
    if (!start) continue;
    const endRaw = text(node.endDate);
    const endParsed = endRaw ? parseSourceDateTime(endRaw, ctx.timezone) : null;
    // A date-only schema.org endDate is the last day; stored all-day ends are exclusive.
    const end =
      endParsed && endRaw && /^\d{4}-\d{2}-\d{2}$/.test(endRaw)
        ? new Date(endParsed.getTime() + 86_400_000)
        : endParsed;
    if (start > ctx.to || endedBefore({ start, end, allDay }, ctx.from, ctx.timezone)) continue;

    const location = asArray(node.location).find(isObject);
    const geo = location && isObject(location.geo) ? location.geo : undefined;
    const lat = geo ? Number(geo.latitude) : NaN;
    const lon = geo ? Number(geo.longitude) : NaN;
    const url = safeUrl(node.url, ctx.pageUrl) ?? safeUrl(ctx.pageUrl);
    const externalId =
      url && url !== ctx.pageUrl ? `${url}#${start.toISOString()}` : stableHash(title, startRaw);
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    const description = plainText(node.description);
    const performers = asArray(node.performer)
      .map((p) => (isObject(p) ? text(p.name) : text(p)))
      .filter((p): p is string => !!p);
    const offer = price(node.offers);
    const eventType = nodeTypes.find(isEventType)?.replace(/Event$/, '');

    events.push({
      ref: { source: 'jsonld', externalId, ...(url ? { url } : {}) },
      title,
      description,
      start: start.toISOString(),
      end: end && end > start ? end.toISOString() : undefined,
      allDay,
      timezone: allDay ? undefined : ctx.timezone,
      venue: {
        name: (location && plainText(location.name, 200)) || ctx.venue.name,
        address: (location && address(location.address)) || ctx.venue.address,
        ...(isValidPoint(lat, lon) ? { lat, lon } : { lat: ctx.venue.lat, lon: ctx.venue.lon }),
      },
      category: categorize(eventType, title, description),
      genres: [],
      performers,
      priceMin: offer.min,
      priceMax: offer.max,
      currency: offer.currency,
      imageUrl: image(node.image, ctx.pageUrl),
      url,
    });
  }
  return events;
}

export function jsonLdPage(fetchImpl: FetchLike = fetch): VenueFeedSource {
  return {
    id: 'jsonld',
    handles: 'jsonld',
    async venueEvents(q: VenueQuery): Promise<SourceResult> {
      if (q.source.type !== 'jsonld') return { events: [], calls: 0 };
      const html = await getText(fetchImpl, 'jsonld', q.source.url, { publicOnly: true });
      return {
        events: parseJsonLdEvents(html, {
          pageUrl: q.source.url,
          timezone: q.timezone,
          from: q.from,
          to: q.to,
          venue: q.venue,
        }),
        calls: 0,
      };
    },
  };
}
