import { z } from 'zod';
import { getJson } from '@/lib/sources/http';
import type { FetchLike } from '@/lib/sources/types';

const results = z.array(z.object({ lat: z.string(), lon: z.string(), display_name: z.string() }));

export interface Place {
  lat: number;
  lon: number;
  label: string;
}

const MIN_INTERVAL_MS = 1100;
let lastCall = 0;

/**
 * Looks up an address with OpenStreetMap's Nominatim. Its usage policy allows one request per
 * second, so calls are spaced out within this process.
 */
export async function geocode(
  query: string,
  fetchImpl: FetchLike = fetch,
  limit = 5,
): Promise<Place[]> {
  // Reserve the next free slot before waiting, so concurrent callers queue up one per second.
  const slot = Math.max(Date.now(), lastCall + MIN_INTERVAL_MS);
  lastCall = slot;
  const wait = slot - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: String(limit) });
  const data = await getJson(
    fetchImpl,
    'geocoder',
    `https://nominatim.openstreetmap.org/search?${params}`,
    results,
  );
  return data
    .map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), label: r.display_name }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

/** A short place name ("Austin, Texas") from Nominatim's long display name. */
export function shortLabel(label: string): string {
  const parts = label.split(',').map((p) => p.trim());
  return parts.length > 3 ? parts.slice(0, 2).join(', ') : label;
}
