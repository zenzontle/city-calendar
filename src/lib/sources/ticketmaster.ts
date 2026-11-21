import { z } from 'zod';
import { categorize } from '@/lib/events/categories';
import type { NormalizedEvent } from '@/lib/events/model';
import { geohash } from '@/lib/geo';
import { zonedToUtc } from '@/lib/time';
import { getJson, plainText, safeUrl } from './http';
import type {
  AreaQuery,
  DiscoverySource,
  FetchLike,
  SourceResult,
  VenueFeedSource,
  VenueQuery,
  VenueSearchSource,
} from './types';

const BASE = 'https://app.ticketmaster.com/discovery/v2';
const PAGE_SIZE = 200;
// The Discovery API refuses pages past the 1,000th result.
const MAX_PAGES = 5;

const venue = z.object({
  id: z.string(),
  name: z.string().optional(),
  url: z.string().optional(),
  timezone: z.string().optional(),
  address: z.object({ line1: z.string().optional() }).optional(),
  city: z.object({ name: z.string().optional() }).optional(),
  state: z.object({ stateCode: z.string().optional() }).optional(),
  location: z.object({ latitude: z.string(), longitude: z.string() }).optional(),
});

const event = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string().optional(),
  info: z.string().optional(),
  description: z.string().optional(),
  images: z.array(z.object({ url: z.string(), width: z.number().optional() })).optional(),
  dates: z.object({
    timezone: z.string().optional(),
    start: z.object({
      localDate: z.string().optional(),
      localTime: z.string().optional(),
      dateTime: z.string().optional(),
      dateTBD: z.boolean().optional(),
      dateTBA: z.boolean().optional(),
      timeTBA: z.boolean().optional(),
      noSpecificTime: z.boolean().optional(),
    }),
    end: z.object({ dateTime: z.string().optional() }).optional(),
  }),
  classifications: z
    .array(
      z.object({
        segment: z.object({ name: z.string() }).optional(),
        genre: z.object({ name: z.string() }).optional(),
        subGenre: z.object({ name: z.string() }).optional(),
      }),
    )
    .optional(),
  priceRanges: z
    .array(
      z.object({
        min: z.number().optional(),
        max: z.number().optional(),
        currency: z.string().optional(),
      }),
    )
    .optional(),
  _embedded: z
    .object({
      venues: z.array(venue).optional(),
      attractions: z.array(z.object({ name: z.string() })).optional(),
    })
    .optional(),
});

const eventsPage = z.object({
  _embedded: z.object({ events: z.array(event) }).optional(),
  page: z.object({ totalPages: z.number(), number: z.number() }),
});

const venuesPage = z.object({
  _embedded: z.object({ venues: z.array(venue) }).optional(),
});

type TmEvent = z.infer<typeof event>;
type TmVenue = z.infer<typeof venue>;

const isUsefulLabel = (name?: string) => name && name !== 'Undefined' && name !== 'Other';

/** Ticketmaster wants `YYYY-MM-DDTHH:mm:ssZ`, without milliseconds. */
const tmDate = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

function venueAddress(v: TmVenue): string | undefined {
  const parts = [v.address?.line1, v.city?.name, v.state?.stateCode].filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
}

export function normalizeTicketmaster(raw: TmEvent, fallbackZone: string): NormalizedEvent | null {
  const { start } = raw.dates;
  if (start.dateTBD || start.dateTBA || !start.localDate) return null;
  const v = raw._embedded?.venues?.[0];
  const timezone = raw.dates.timezone ?? v?.timezone;
  const allDay = !start.localTime || !!start.noSpecificTime || !!start.timeTBA;
  let startAt: Date;
  if (allDay) startAt = new Date(`${start.localDate}T00:00:00Z`);
  else if (start.dateTime) startAt = new Date(start.dateTime);
  else startAt = zonedToUtc(`${start.localDate}T${start.localTime}`, timezone ?? fallbackZone);
  if (Number.isNaN(startAt.getTime())) return null;

  const c = raw.classifications?.[0];
  const genres = [c?.genre?.name, c?.subGenre?.name].filter(isUsefulLabel) as string[];
  const price = raw.priceRanges?.[0];
  const image = [...(raw.images ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  const lat = v?.location ? Number(v.location.latitude) : undefined;
  const lon = v?.location ? Number(v.location.longitude) : undefined;
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0);
  const endAt = raw.dates.end?.dateTime ? new Date(raw.dates.end.dateTime) : undefined;
  const url = safeUrl(raw.url);

  return {
    ref: { source: 'ticketmaster', externalId: raw.id, ...(url ? { url } : {}) },
    title: raw.name.trim(),
    description: plainText(raw.description ?? raw.info),
    start: startAt.toISOString(),
    end: endAt && !Number.isNaN(endAt.getTime()) ? endAt.toISOString() : undefined,
    allDay,
    timezone,
    venue: v?.name
      ? {
          name: v.name,
          address: venueAddress(v),
          ...(hasPoint ? { lat, lon } : {}),
          timezone: v.timezone,
          externalId: v.id,
        }
      : undefined,
    category: categorize(c?.genre?.name, c?.subGenre?.name, c?.segment?.name, raw.name),
    genres,
    performers: (raw._embedded?.attractions ?? []).map((a) => a.name),
    priceMin: price?.min,
    priceMax: price?.max,
    currency: price?.currency,
    imageUrl: safeUrl(image?.url),
    url,
  };
}

export function ticketmaster(
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): DiscoverySource & VenueFeedSource & VenueSearchSource {
  async function pages(params: URLSearchParams, timezone: string): Promise<SourceResult> {
    const events: NormalizedEvent[] = [];
    let calls = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      params.set('page', String(page));
      const url = `${BASE}/events.json?${params}&apikey=${encodeURIComponent(apiKey)}`;
      const data = await getJson(fetchImpl, 'ticketmaster', url, eventsPage);
      calls++;
      for (const raw of data._embedded?.events ?? []) {
        const normalized = normalizeTicketmaster(raw, timezone);
        if (normalized) events.push(normalized);
      }
      if (data.page.number + 1 >= data.page.totalPages) break;
    }
    return { events, calls };
  }

  const baseParams = (from: Date, to: Date) =>
    new URLSearchParams({
      startDateTime: tmDate(from),
      endDateTime: tmDate(to),
      size: String(PAGE_SIZE),
      sort: 'date,asc',
    });

  return {
    id: 'ticketmaster',
    handles: 'ticketmaster',

    discover(q: AreaQuery) {
      const params = baseParams(q.from, q.to);
      params.set('geoPoint', geohash(q, 9));
      params.set('radius', String(Math.round(q.radiusKm)));
      params.set('unit', 'km');
      return pages(params, q.timezone);
    },

    venueEvents(q: VenueQuery) {
      if (q.source.type !== 'ticketmaster') return Promise.resolve({ events: [], calls: 0 });
      const params = baseParams(q.from, q.to);
      params.set('venueId', q.source.venueId);
      return pages(params, q.timezone);
    },

    async searchVenues({ text, lat, lon }) {
      const params = new URLSearchParams({
        keyword: text,
        latlong: `${lat},${lon}`,
        radius: '100',
        unit: 'km',
        size: '20',
      });
      const url = `${BASE}/venues.json?${params}&apikey=${encodeURIComponent(apiKey)}`;
      const data = await getJson(fetchImpl, 'ticketmaster', url, venuesPage);
      return (data._embedded?.venues ?? [])
        .filter((v) => v.name)
        .map((v) => {
          const vLat = v.location ? Number(v.location.latitude) : NaN;
          const vLon = v.location ? Number(v.location.longitude) : NaN;
          return {
            name: v.name!,
            address: venueAddress(v),
            ...(Number.isFinite(vLat) && Number.isFinite(vLon) ? { lat: vLat, lon: vLon } : {}),
            timezone: v.timezone,
            website: safeUrl(v.url),
            source: { type: 'ticketmaster' as const, venueId: v.id },
          };
        });
    },
  };
}
