import { fail, handle, json } from '@/lib/api';
import { distanceKm } from '@/lib/geo';
import { sourcesFromEnv } from '@/lib/sources/registry';
import type { VenueSearchResult } from '@/lib/sources/types';
import { getStore } from '@/lib/store';

/** Searches Ticketmaster and SeatGeek venues near home. */
export function GET(request: Request) {
  return handle(async () => {
    const q = new URL(request.url).searchParams.get('q')?.trim();
    if (!q || q.length > 100) return fail('Enter a venue name.');
    const prefs = await getStore().getPreferences();
    if (!prefs.home) return fail('Set a home location in Settings first.', 409);
    const { venueSearch } = sourcesFromEnv();
    const results = await Promise.allSettled(
      venueSearch.map((s) =>
        s.searchVenues({ text: q, lat: prefs.home!.lat, lon: prefs.home!.lon }),
      ),
    );
    const venues: (VenueSearchResult & { distanceKm?: number })[] = [];
    const errors: string[] = [];
    for (const r of results) {
      if (r.status === 'rejected') errors.push((r.reason as Error).message);
      else
        venues.push(
          ...r.value.map((v) => ({
            ...v,
            distanceKm:
              v.lat !== undefined && v.lon !== undefined
                ? distanceKm(prefs.home!, { lat: v.lat, lon: v.lon })
                : undefined,
          })),
        );
    }
    venues.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    return json({ venues, errors, searched: venueSearch.map((s) => s.id) });
  });
}
