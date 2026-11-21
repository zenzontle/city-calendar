import { z } from 'zod';
import { handle, json, readBody } from '@/lib/api';
import { venueSourceSchema, type Venue } from '@/lib/events/model';
import { venueId } from '@/lib/ingest/ingest';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

const body = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  timezone: z.string().max(64).optional(),
  website: z.string().url().optional(),
  sources: z.array(venueSourceSchema).max(10),
});

export function GET() {
  return handle(async () => {
    const venues = await getStore().listVenues();
    venues.sort((a, b) => Number(b.followed) - Number(a.followed) || a.name.localeCompare(b.name));
    return json({ venues });
  });
}

/** Follows a venue, merging into a stored one that shares an external id or the same id. */
export function POST(request: Request) {
  return handle(async () => {
    const parsed = await readBody(request, body);
    if ('response' in parsed) return parsed.response;
    const input = parsed.data;
    const store = getStore();
    const venues = await store.listVenues();
    const externalIds: Venue['externalIds'] = {};
    for (const s of input.sources) {
      if (s.type === 'ticketmaster' || s.type === 'seatgeek') externalIds[s.type] = s.venueId;
    }
    const id = venueId(input.name, input.lat, input.lon);
    const existing =
      venues.find((v) => v.id === id) ??
      venues.find((v) =>
        Object.entries(externalIds).some(
          ([k, value]) => v.externalIds[k as keyof Venue['externalIds']] === value,
        ),
      );
    const sources = [...(existing?.sources ?? [])];
    for (const s of input.sources) {
      if (!sources.some((x) => JSON.stringify(x) === JSON.stringify(s))) sources.push(s);
    }
    const venue: Venue = {
      ...(existing ?? { id, name: input.name, externalIds: {}, sources: [] }),
      address: existing?.address ?? input.address,
      lat: existing?.lat ?? input.lat,
      lon: existing?.lon ?? input.lon,
      timezone: existing?.timezone ?? input.timezone,
      website: existing?.website ?? input.website,
      externalIds: { ...existing?.externalIds, ...externalIds },
      sources,
      followed: true,
    };
    await store.saveVenues([venue]);
    return json({ venue }, existing ? 200 : 201);
  });
}
