import {
  storedEventSchema,
  venueSchema,
  type NormalizedEvent,
  type Preferences,
  type SourceId,
  type StoredEvent,
  type Venue,
} from '@/lib/events/model';
import { distanceKm } from '@/lib/geo';
import { stableHash } from '@/lib/hash';
import type { Place } from '@/lib/geocode';
import type { AreaQuery, DiscoverySource, VenueFeedSource } from '@/lib/sources/types';
import { monthKey, type Store } from '@/lib/store/types';
import { addDays } from '@/lib/time';
import { EventIndex, mergeInto, normalizeVenueName, titlesMatch } from './dedup';

/** SerpApi's free plan allows 250 searches a month; leave headroom for manual tests. */
export const SERPAPI_MONTHLY_CAP = 200;
/** Google Events results change slowly, so search them at most this often. */
export const SERPAPI_MIN_INTERVAL_MS = 6 * 86_400_000;
const PRUNE_AFTER_MS = 2 * 86_400_000;
const MAX_GEOCODES_PER_RUN = 15;

export interface IngestDeps {
  store: Store;
  discovery: DiscoverySource[];
  venueFeeds: VenueFeedSource[];
  /** Built per run, since its budget depends on stored usage. */
  serpapi?: (budget: number, prefs: Preferences, onCall: () => Promise<void>) => DiscoverySource;
  geocode?: (query: string) => Promise<Place[]>;
  now?: () => Date;
}

export interface IngestSummary {
  fetched: number;
  created: number;
  updated: number;
  pruned: number;
  sources: { source: string; events: number; error?: string }[];
}

/** Deterministic id from the first source that reported the event. */
export const eventId = (source: SourceId, externalId: string) =>
  `${source}-${stableHash(externalId)}${stableHash(source, externalId)}`;
export const venueId = (name: string, lat?: number, lon?: number) =>
  `v-${stableHash(normalizeVenueName(name) || name.toLowerCase(), lat?.toFixed(3), lon?.toFixed(3))}`;

/** Finds or creates the stored venue for an event's venue details. */
class VenueIndex {
  readonly changed = new Map<string, Venue>();
  private readonly venues: Venue[];

  constructor(venues: Venue[]) {
    this.venues = [...venues];
  }

  get followed() {
    return this.venues.filter((v) => v.followed);
  }

  has(id: string) {
    return this.venues.some((v) => v.id === id);
  }

  /** A known venue with coordinates and the same name, to place events that lack them. */
  locate(name: string): Venue | undefined {
    const key = normalizeVenueName(name);
    return this.venues.find((v) => v.lat !== undefined && normalizeVenueName(v.name) === key);
  }

  resolve(event: NormalizedEvent, feedVenue?: Venue): Venue | undefined {
    if (feedVenue) return feedVenue;
    const info = event.venue;
    if (!info) return undefined;
    const source = event.ref.source;
    const byExternal =
      info.externalId && this.venues.find((v) => v.externalIds[source] === info.externalId);
    const name = normalizeVenueName(info.name);
    const near = (v: Venue, km: number) =>
      v.lat !== undefined && v.lon !== undefined && info.lat !== undefined && info.lon !== undefined
        ? distanceKm({ lat: v.lat, lon: v.lon }, { lat: info.lat, lon: info.lon }) < km
        : undefined;
    const byName =
      this.venues.find((v) => normalizeVenueName(v.name) === name && near(v, 0.1) !== false) ??
      // Sources spell venues differently ("Moody Center ATX"); close by with a similar name counts.
      this.venues.find((v) => near(v, 0.15) === true && titlesMatch(v.name, info.name));
    const found = byExternal || byName;
    if (found) {
      const patch: Partial<Venue> = {};
      if (info.externalId && !found.externalIds[source])
        patch.externalIds = { ...found.externalIds, [source]: info.externalId };
      if (found.lat === undefined && info.lat !== undefined)
        Object.assign(patch, { lat: info.lat, lon: info.lon });
      if (!found.address && info.address) patch.address = info.address;
      if (!found.timezone && info.timezone) patch.timezone = info.timezone;
      if (!Object.keys(patch).length) return found;
      const updated = { ...found, ...patch };
      this.venues[this.venues.indexOf(found)] = updated;
      this.changed.set(updated.id, updated);
      return updated;
    }
    const created: Venue = {
      id: venueId(info.name, info.lat, info.lon),
      name: info.name,
      address: info.address,
      lat: info.lat,
      lon: info.lon,
      timezone: info.timezone,
      followed: false,
      sources: [],
      externalIds: info.externalId ? { [source]: info.externalId } : {},
    };
    const clash = this.venues.find((v) => v.id === created.id);
    if (clash) return clash;
    this.venues.push(created);
    this.changed.set(created.id, created);
    return created;
  }
}

function toStored(event: NormalizedEvent, venue: Venue | undefined, now: string): StoredEvent {
  const { ref, venue: info, ...rest } = event;
  return {
    ...rest,
    id: eventId(ref.source, ref.externalId),
    sources: [ref],
    venueId: venue?.id,
    venueName: venue?.name ?? info?.name,
    address: info?.address ?? venue?.address,
    lat: info?.lat ?? venue?.lat,
    lon: info?.lon ?? venue?.lon,
    updatedAt: now,
  };
}

async function settle<T>(source: string, run: () => Promise<T>) {
  try {
    return { source, value: await run() };
  } catch (error) {
    return { source, error: (error as Error).message };
  }
}

const previousMonth = (date: Date) =>
  monthKey(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1)));

/**
 * Pulls events from every configured source around the home location and from each followed
 * venue, merges duplicates into existing events, and prunes past ones.
 */
export async function ingest(deps: IngestDeps): Promise<IngestSummary> {
  const { store } = deps;
  const now = deps.now?.() ?? new Date();
  const nowIso = now.toISOString();
  const prefs = await store.getPreferences();
  if (!prefs.home) throw new Error('Set a home location in Settings first.');
  const from = now;
  const to = addDays(now, prefs.daysAhead);
  const area: AreaQuery = {
    ...prefs.home,
    radiusKm: prefs.radiusKm,
    from,
    to,
    timezone: prefs.timezone,
    label: prefs.home.label,
  };

  const discovery = [...deps.discovery];
  const month = monthKey(now);
  if (deps.serpapi) {
    const usage = await store.getUsage('serpapi', month);
    // The interval spans month boundaries, so last month's run counts too.
    const lastRuns = [
      usage.lastRunAt,
      (await store.getUsage('serpapi', previousMonth(now))).lastRunAt,
    ];
    const lastRun = Math.max(...lastRuns.map((t) => (t ? Date.parse(t) : 0)));
    const recent = now.getTime() - lastRun < SERPAPI_MIN_INTERVAL_MS;
    const budget = SERPAPI_MONTHLY_CAP - usage.calls;
    const onCall = () => store.recordUsage('serpapi', month, 1, nowIso);
    if (!recent && budget > 0) discovery.push(deps.serpapi(budget, prefs, onCall));
  }

  const venues = new VenueIndex(await store.listVenues());
  const tasks: Promise<{
    source: string;
    value?: { events: NormalizedEvent[]; calls: number };
    error?: string;
    venue?: Venue;
  }>[] = [];
  for (const source of discovery) tasks.push(settle(source.id, () => source.discover(area)));
  for (const venue of venues.followed) {
    for (const feed of venue.sources) {
      const adapter = deps.venueFeeds.find((f) => f.handles === feed.type);
      if (!adapter) continue;
      tasks.push(
        settle(`${feed.type} · ${venue.name}`, () =>
          adapter.venueEvents({
            source: feed,
            venue,
            from,
            to,
            timezone: venue.timezone ?? prefs.timezone,
          }),
        ).then((r) => ({ ...r, venue })),
      );
    }
  }
  const results = await Promise.all(tasks);

  const existing = await store.listEvents({ from, to });
  const index = new EventIndex(existing);
  const changed = new Map<string, StoredEvent>();
  const createdIds = new Set<string>();
  const updatedIds = new Set<string>();
  let fetched = 0;
  let geocodes = 0;
  const venueCoords = new Map<string, Place | null>();

  for (const result of results) {
    for (const incoming of result.value?.events ?? []) {
      fetched++;
      const known =
        incoming.venue?.lat === undefined && incoming.venue && venues.locate(incoming.venue.name);
      if (incoming.venue && known) {
        incoming.venue = { ...incoming.venue, lat: known.lat, lon: known.lon };
      }
      // Google Events gives no coordinates; look the venue up once per run, within budget.
      if (incoming.venue && incoming.venue.lat === undefined && deps.geocode) {
        const query = [incoming.venue.name, incoming.venue.address].filter(Boolean).join(', ');
        if (!venueCoords.has(query) && geocodes < MAX_GEOCODES_PER_RUN) {
          geocodes++;
          venueCoords.set(query, (await deps.geocode(query).catch(() => []))[0] ?? null);
        }
        const place = venueCoords.get(query);
        if (place) incoming.venue = { ...incoming.venue, lat: place.lat, lon: place.lon };
      }
      const venue = venues.resolve(incoming, result.venue);
      const match = index.find(incoming);
      if (match) {
        const merged = mergeInto(match, incoming, nowIso);
        // Also replaces the id of a venue that was removed since the event was stored.
        if ((!merged.venueId || !venues.has(merged.venueId)) && venue) merged.venueId = venue.id;
        if (result.venue) merged.venueId = result.venue.id;
        index.replace(match, merged);
        changed.set(merged.id, merged);
        if (!createdIds.has(merged.id)) updatedIds.add(merged.id);
      } else {
        const stored = toStored(incoming, venue, nowIso);
        index.add(stored);
        changed.set(stored.id, stored);
        createdIds.add(stored.id);
      }
    }
  }

  // Stores validate on read, so one malformed record from a feed would break every later read.
  // Anything that fails the schema is dropped here instead.
  const validVenues = [...venues.changed.values()].filter((v) => venueSchema.safeParse(v).success);
  const validIds = new Set([
    ...(await store.listVenues()).map((v) => v.id),
    ...validVenues.map((v) => v.id),
  ]);
  const validEvents = [...changed.values()]
    .map((e) => (e.venueId && !validIds.has(e.venueId) ? { ...e, venueId: undefined } : e))
    .filter((e) => storedEventSchema.safeParse(e).success);
  if (validVenues.length) await store.saveVenues(validVenues);
  if (validEvents.length) await store.saveEvents(validEvents);
  const pruned = await store.pruneEvents(new Date(now.getTime() - PRUNE_AFTER_MS));

  return {
    fetched,
    created: createdIds.size,
    updated: updatedIds.size,
    pruned,
    sources: results.map((r) => ({
      source: r.source,
      events: r.value?.events.length ?? 0,
      ...(r.error ? { error: r.error } : {}),
    })),
  };
}
