import { z } from 'zod';
import { categorize } from '@/lib/events/categories';
import type { NormalizedEvent } from '@/lib/events/model';
import { getJson, plainText, safeUrl } from './http';
import type { FetchLike, SourceResult, VenueFeedSource, VenueQuery } from './types';

const BASE = 'https://www.eventbriteapi.com/v3';
const MAX_PAGES = 5;

const event = z.object({
  id: z.string(),
  name: z.object({ text: z.string().nullish() }),
  description: z.object({ text: z.string().nullish() }).nullish(),
  url: z.string().nullish(),
  start: z.object({ utc: z.string(), timezone: z.string().nullish() }),
  end: z.object({ utc: z.string() }).nullish(),
  is_free: z.boolean().nullish(),
  logo: z.object({ url: z.string().nullish() }).nullish(),
  category: z.object({ name: z.string().nullish() }).nullish(),
  venue: z
    .object({
      name: z.string().nullish(),
      latitude: z.string().nullish(),
      longitude: z.string().nullish(),
      address: z.object({ localized_address_display: z.string().nullish() }).nullish(),
    })
    .nullish(),
});

const eventsPage = z.object({
  events: z.array(event),
  pagination: z.object({
    has_more_items: z.boolean(),
    continuation: z.string().nullish(),
  }),
});

type EbEvent = z.infer<typeof event>;

export function normalizeEventbrite(
  raw: EbEvent,
  venue: VenueQuery['venue'],
): NormalizedEvent | null {
  const title = raw.name.text?.trim();
  const start = new Date(raw.start.utc);
  if (!title || Number.isNaN(start.getTime())) return null;
  const end = raw.end ? new Date(raw.end.utc) : undefined;
  const lat = Number(raw.venue?.latitude);
  const lon = Number(raw.venue?.longitude);
  const url = safeUrl(raw.url);
  const description = plainText(raw.description?.text);
  return {
    ref: { source: 'eventbrite', externalId: raw.id, ...(url ? { url } : {}) },
    title,
    description,
    start: start.toISOString(),
    end: end && end > start ? end.toISOString() : undefined,
    allDay: false,
    timezone: raw.start.timezone ?? undefined,
    venue: {
      name: raw.venue?.name ?? venue.name,
      address: raw.venue?.address?.localized_address_display ?? venue.address,
      ...(Number.isFinite(lat) && Number.isFinite(lon) && raw.venue?.latitude
        ? { lat, lon }
        : { lat: venue.lat, lon: venue.lon }),
    },
    category: categorize(raw.category?.name, title, description),
    genres: raw.category?.name ? [raw.category.name] : [],
    performers: [],
    ...(raw.is_free ? { priceMin: 0, priceMax: 0 } : {}),
    imageUrl: safeUrl(raw.logo?.url),
    url,
  };
}

/** Eventbrite only allows listing events per organizer, so it serves followed venues only. */
export function eventbrite(token: string, fetchImpl: FetchLike = fetch): VenueFeedSource {
  return {
    id: 'eventbrite',
    handles: 'eventbrite',
    async venueEvents(q: VenueQuery): Promise<SourceResult> {
      if (q.source.type !== 'eventbrite') return { events: [], calls: 0 };
      const events: NormalizedEvent[] = [];
      let calls = 0;
      let continuation: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const params = new URLSearchParams({
          status: 'live',
          order_by: 'start_asc',
          expand: 'venue,category',
          'start_date.range_start': q.from.toISOString().slice(0, 19) + 'Z',
          'start_date.range_end': q.to.toISOString().slice(0, 19) + 'Z',
        });
        if (continuation) params.set('continuation', continuation);
        const url = `${BASE}/organizers/${encodeURIComponent(q.source.organizerId)}/events/?${params}`;
        const data = await getJson(fetchImpl, 'eventbrite', url, eventsPage, {
          headers: { Authorization: `Bearer ${token}` },
        });
        calls++;
        for (const raw of data.events) {
          const normalized = normalizeEventbrite(raw, q.venue);
          if (normalized) events.push(normalized);
        }
        if (!data.pagination.has_more_items || !data.pagination.continuation) break;
        continuation = data.pagination.continuation;
      }
      return { events, calls };
    },
  };
}
