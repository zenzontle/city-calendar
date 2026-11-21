import { z } from 'zod';
import { categorize } from '@/lib/events/categories';
import type { NormalizedEvent } from '@/lib/events/model';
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

const BASE = 'https://api.seatgeek.com/2';
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

const venue = z.object({
  id: z.number(),
  name: z.string(),
  address: z.string().nullish(),
  extended_address: z.string().nullish(),
  url: z.string().nullish(),
  timezone: z.string().nullish(),
  location: z.object({ lat: z.number(), lon: z.number() }).nullish(),
});

const event = z.object({
  id: z.number(),
  title: z.string(),
  url: z.string().nullish(),
  description: z.string().nullish(),
  datetime_utc: z.string(),
  datetime_tbd: z.boolean().nullish(),
  date_tbd: z.boolean().nullish(),
  time_tbd: z.boolean().nullish(),
  enddatetime_utc: z.string().nullish(),
  datetime_local: z.string().nullish(),
  type: z.string().nullish(),
  taxonomies: z.array(z.object({ name: z.string() })).nullish(),
  performers: z
    .array(
      z.object({
        name: z.string(),
        image: z.string().nullish(),
        genres: z.array(z.object({ name: z.string() })).nullish(),
      }),
    )
    .nullish(),
  venue: venue.nullish(),
  stats: z
    .object({ lowest_price: z.number().nullish(), highest_price: z.number().nullish() })
    .nullish(),
});

const eventsPage = z.object({
  events: z.array(event),
  meta: z.object({ total: z.number(), page: z.number(), per_page: z.number() }),
});
const venuesPage = z.object({ venues: z.array(venue) });

type SgEvent = z.infer<typeof event>;

const utc = (value: string) => new Date(/Z|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`);
const sgDate = (date: Date) => date.toISOString().slice(0, 19);

export function normalizeSeatGeek(raw: SgEvent): NormalizedEvent | null {
  if (raw.date_tbd || raw.datetime_tbd) return null;
  const allDay = !!raw.time_tbd;
  const startAt =
    allDay && raw.datetime_local
      ? new Date(`${raw.datetime_local.slice(0, 10)}T00:00:00Z`)
      : utc(raw.datetime_utc);
  if (Number.isNaN(startAt.getTime())) return null;
  const endAt = raw.enddatetime_utc ? utc(raw.enddatetime_utc) : undefined;
  const v = raw.venue;
  const taxonomy = raw.taxonomies?.map((t) => t.name.replace(/_/g, ' ')) ?? [];
  const genres = [
    ...new Set((raw.performers ?? []).flatMap((p) => p.genres?.map((g) => g.name) ?? [])),
  ];
  const url = safeUrl(raw.url);
  const address = [v?.address, v?.extended_address].filter(Boolean).join(', ') || undefined;

  return {
    ref: { source: 'seatgeek', externalId: String(raw.id), ...(url ? { url } : {}) },
    title: raw.title.trim(),
    description: plainText(raw.description),
    start: startAt.toISOString(),
    end: endAt && !Number.isNaN(endAt.getTime()) ? endAt.toISOString() : undefined,
    allDay,
    timezone: v?.timezone ?? undefined,
    venue: v
      ? {
          name: v.name,
          address,
          ...(v.location ? { lat: v.location.lat, lon: v.location.lon } : {}),
          timezone: v.timezone ?? undefined,
          externalId: String(v.id),
        }
      : undefined,
    category: categorize(...genres, raw.type?.replace(/_/g, ' '), ...taxonomy, raw.title),
    genres,
    performers: (raw.performers ?? []).map((p) => p.name),
    priceMin: raw.stats?.lowest_price ?? undefined,
    priceMax: raw.stats?.highest_price ?? undefined,
    currency: raw.stats?.lowest_price != null ? 'USD' : undefined,
    imageUrl: safeUrl(raw.performers?.find((p) => p.image)?.image),
    url,
  };
}

export function seatgeek(
  clientId: string,
  fetchImpl: FetchLike = fetch,
): DiscoverySource & VenueFeedSource & VenueSearchSource {
  async function pages(params: URLSearchParams): Promise<SourceResult> {
    const events: NormalizedEvent[] = [];
    let calls = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      params.set('page', String(page));
      const url = `${BASE}/events?${params}&client_id=${encodeURIComponent(clientId)}`;
      const data = await getJson(fetchImpl, 'seatgeek', url, eventsPage);
      calls++;
      for (const raw of data.events) {
        const normalized = normalizeSeatGeek(raw);
        if (normalized) events.push(normalized);
      }
      if (data.meta.page * data.meta.per_page >= data.meta.total) break;
    }
    return { events, calls };
  }

  const baseParams = (from: Date, to: Date) =>
    new URLSearchParams({
      'datetime_utc.gte': sgDate(from),
      'datetime_utc.lte': sgDate(to),
      per_page: String(PAGE_SIZE),
      sort: 'datetime_utc.asc',
    });

  return {
    id: 'seatgeek',
    handles: 'seatgeek',

    discover(q: AreaQuery) {
      const params = baseParams(q.from, q.to);
      params.set('lat', String(q.lat));
      params.set('lon', String(q.lon));
      params.set('range', `${Math.round(q.radiusKm)}km`);
      return pages(params);
    },

    venueEvents(q: VenueQuery) {
      if (q.source.type !== 'seatgeek') return Promise.resolve({ events: [], calls: 0 });
      const params = baseParams(q.from, q.to);
      params.set('venue.id', q.source.venueId);
      return pages(params);
    },

    async searchVenues({ text, lat, lon }) {
      const params = new URLSearchParams({
        q: text,
        lat: String(lat),
        lon: String(lon),
        range: '100km',
        per_page: '20',
      });
      const url = `${BASE}/venues?${params}&client_id=${encodeURIComponent(clientId)}`;
      const data = await getJson(fetchImpl, 'seatgeek', url, venuesPage);
      return data.venues.map((v) => ({
        name: v.name,
        address: [v.address, v.extended_address].filter(Boolean).join(', ') || undefined,
        ...(v.location ? { lat: v.location.lat, lon: v.location.lon } : {}),
        timezone: v.timezone ?? undefined,
        website: safeUrl(v.url),
        source: { type: 'seatgeek' as const, venueId: String(v.id) },
      }));
    },
  };
}
