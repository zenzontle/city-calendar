import type { VenueSource } from '@/lib/events/model';
import { isValidPoint } from '@/lib/geo';
import { getText, isPublicHttpUrl, safeUrl } from '@/lib/sources/http';
import { jsonLdNodes, pageHasJsonLdEvents } from '@/lib/sources/jsonld';
import type { FetchLike } from '@/lib/sources/types';

export interface Detection {
  sources: VenueSource[];
  /** Venue name and address from the page, when it says. */
  name?: string;
  address?: string;
  lat?: number;
  lon?: number;
}

const isCalendar = (text: string) => /^\s*BEGIN:VCALENDAR/i.test(text);
const webcalToHttps = (url: string) => url.replace(/^webcal:\/\//i, 'https://');

/** iCal links in a page: `<link rel=alternate type=text/calendar>` and `.ics` / webcal anchors. */
export function calendarLinks(html: string, base: string): string[] {
  const links = new Set<string>();
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/type\s*=\s*["']?text\/calendar/i.test(tag)) continue;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const url = href && safeUrl(webcalToHttps(href), base);
    if (url) links.add(url);
  }
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = m[1].replace(/&amp;/g, '&');
    if (!/^webcal:|\.ics(\?|$)|[?&]ical=1\b|\/ical\/?$/i.test(href)) continue;
    const url = safeUrl(webcalToHttps(href), base);
    if (url) links.add(url);
  }
  return [...links];
}

/** Eventbrite organizer ids from links like eventbrite.com/o/venue-name-12345678901. */
export function eventbriteOrganizers(html: string): string[] {
  const ids = new Set<string>();
  for (const m of html.matchAll(/eventbrite\.[a-z.]+\/o\/[a-z0-9-]*?-?(\d{8,})/gi)) ids.add(m[1]);
  return [...ids];
}

function placeFromJsonLd(html: string): Pick<Detection, 'name' | 'address' | 'lat' | 'lon'> {
  for (const node of jsonLdNodes(html)) {
    const type = String(node['@type'] ?? '');
    if (
      !/Place|Venue|Theater|MusicVenue|Bar|Restaurant|Organization|LocalBusiness|Museum|Stadium/i.test(
        type,
      )
    )
      continue;
    const name = typeof node.name === 'string' ? node.name : undefined;
    const addr = node.address as Record<string, unknown> | string | undefined;
    const address =
      typeof addr === 'string'
        ? addr
        : addr
          ? [addr.streetAddress, addr.addressLocality, addr.addressRegion]
              .filter((p) => typeof p === 'string')
              .join(', ') || undefined
          : undefined;
    const geo = node.geo as Record<string, unknown> | undefined;
    const lat = Number(geo?.latitude);
    const lon = Number(geo?.longitude);
    return {
      name,
      address,
      ...(geo && geo.latitude != null && geo.longitude != null && isValidPoint(lat, lon)
        ? { lat, lon }
        : {}),
    };
  }
  return {};
}

const title = (html: string) =>
  /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i.exec(html)?.[1] ??
  /<title[^>]*>([^<]+)<\/title>/i
    .exec(html)?.[1]
    ?.split(/[|–—-]/)[0]
    ?.trim();

/**
 * Works out how to follow a venue from its website: a calendar feed, JSON-LD events on the
 * page or a linked events page, or an Eventbrite organizer.
 */
export async function detectVenueSources(
  input: string,
  fetchImpl: FetchLike = fetch,
): Promise<Detection> {
  const url = safeUrl(webcalToHttps(input.trim()));
  if (!url || !isPublicHttpUrl(url)) throw new Error('Enter a public http(s) address.');
  const fetchPage = (u: string) => getText(fetchImpl, 'venue page', u, { publicOnly: true });

  const page = await fetchPage(url);
  if (isCalendar(page)) return { sources: [{ type: 'ical', url }] };

  const sources: VenueSource[] = [];
  const place = placeFromJsonLd(page);
  for (const link of calendarLinks(page, url).slice(0, 3)) {
    const body = await fetchPage(link).catch(() => '');
    if (isCalendar(body)) {
      sources.push({ type: 'ical', url: link });
      break;
    }
  }
  if (pageHasJsonLdEvents(page)) {
    sources.push({ type: 'jsonld', url });
  } else {
    // Venue home pages usually link their listings from an "events" or "calendar" page.
    const listing = [
      ...page.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([^<]{0,60})</gi),
    ]
      .filter(([, href, label]) =>
        /event|calendar|shows?|concerts?|schedule|lineup/i.test(`${href} ${label}`),
      )
      .filter(([, href]) => !/^webcal:|\.ics(\?|$)/i.test(href))
      .map(([, href]) => safeUrl(href.replace(/&amp;/g, '&'), url))
      .find((u): u is string => !!u && new URL(u).host === new URL(url).host && u !== url);
    if (listing) {
      const body = await fetchPage(listing).catch(() => '');
      if (pageHasJsonLdEvents(body)) sources.push({ type: 'jsonld', url: listing });
      if (!sources.some((s) => s.type === 'ical')) {
        for (const link of calendarLinks(body, listing).slice(0, 2)) {
          const cal = await fetchPage(link).catch(() => '');
          if (isCalendar(cal)) {
            sources.push({ type: 'ical', url: link });
            break;
          }
        }
      }
    }
  }
  const organizer = eventbriteOrganizers(page)[0];
  if (organizer) sources.push({ type: 'eventbrite', organizerId: organizer });

  return {
    sources,
    name: place.name ?? title(page),
    address: place.address,
    lat: place.lat,
    lon: place.lon,
  };
}
