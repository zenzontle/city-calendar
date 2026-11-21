import type { NormalizedEvent, SourceRef, StoredEvent } from '@/lib/events/model';
import { distanceKm } from '@/lib/geo';

/** Jaro-Winkler similarity in [0, 1]. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = new Array<boolean>(a.length).fill(false);
  const bMatches = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - window);
    const hi = Math.min(b.length - 1, i + window);
    for (let j = lo; j <= hi; j++) {
      if (bMatches[j] || a[i] !== b[j]) continue;
      aMatches[i] = bMatches[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let transpositions = 0;
  for (let i = 0, j = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[j]) j++;
    if (a[i] !== b[j]) transpositions++;
    j++;
  }
  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - transpositions / 2) / m) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

const NOISE =
  /\b(the|a|an|live|in concert|tour|tickets?|presents?|with special guests?|w\/|feat\.?|ft\.?|featuring|and|&)\b/g;

/** Lowercases and drops punctuation, accents and filler words such as "live" or "tour". */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^a-z0-9&/ ]+/g, ' ')
    .replace(NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const normalizeVenueName = (name: string) =>
  normalizeTitle(name)
    .replace(/\b(venue|hall|theater|theatre)\b/g, '')
    .trim();

const TITLE_THRESHOLD = 0.85;
const START_WINDOW_MS = 2 * 3_600_000;
const NEARBY_KM = 0.15;

interface Comparable {
  title: string;
  start: string;
  allDay: boolean;
  venueName?: string;
  lat?: number;
  lon?: number;
}

function sameVenue(a: Comparable, b: Comparable): boolean {
  if (a.venueName && b.venueName) {
    const x = normalizeVenueName(a.venueName);
    const y = normalizeVenueName(b.venueName);
    if (x && y && (x === y || jaroWinkler(x, y) >= 0.9)) return true;
  }
  // Names differ between sources ("Moody Center ATX"), so nearby coordinates also count.
  if (a.lat !== undefined && a.lon !== undefined && b.lat !== undefined && b.lon !== undefined) {
    return distanceKm({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }) <= NEARBY_KM;
  }
  return false;
}

function sameTime(a: Comparable, b: Comparable): boolean {
  const diff = Math.abs(Date.parse(a.start) - Date.parse(b.start));
  // All-day starts are midnight UTC of the local date, while an evening show in the Americas
  // starts the next UTC day, so an all-day copy matches anything within a day and a half.
  if (a.allDay || b.allDay) return diff < 36 * 3_600_000;
  return diff <= START_WINDOW_MS;
}

export function titlesMatch(a: string, b: string): boolean {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // One listing often has extra text ("Artist" vs "Artist: Tour Name").
  if (x.length >= 6 && y.length >= 6 && (x.includes(y) || y.includes(x))) return true;
  return jaroWinkler(x, y) >= TITLE_THRESHOLD;
}

export function isSameEvent(a: Comparable, b: Comparable): boolean {
  return sameTime(a, b) && sameVenue(a, b) && titlesMatch(a.title, b.title);
}

/** Sources whose event ids stay the same when a listing is edited. */
const STABLE_ID_SOURCES = new Set<SourceRef['source']>([
  'ticketmaster',
  'seatgeek',
  'eventbrite',
  'ical',
]);

const refKey = (ref: SourceRef) => `${ref.source}:${ref.externalId}`;

export const comparable = (event: NormalizedEvent): Comparable => ({
  title: event.title,
  start: event.start,
  allDay: event.allDay,
  venueName: event.venue?.name,
  lat: event.venue?.lat,
  lon: event.venue?.lon,
});

const SOURCE_RANK: Record<SourceRef['source'], number> = {
  ticketmaster: 0,
  seatgeek: 1,
  eventbrite: 2,
  jsonld: 3,
  ical: 4,
  serpapi: 5,
};

/**
 * Folds an incoming event into a stored one. Keeps every source link, prefers timed starts
 * over all-day ones, and fills fields the stored copy lacks.
 */
export function mergeInto(
  existing: StoredEvent,
  incoming: NormalizedEvent,
  now: string,
): StoredEvent {
  const sources = existing.sources.some((s) => refKey(s) === refKey(incoming.ref))
    ? existing.sources.map((s) => (refKey(s) === refKey(incoming.ref) ? incoming.ref : s))
    : [...existing.sources, incoming.ref];
  sources.sort((a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source]);
  const ranksHigher = SOURCE_RANK[incoming.ref.source] <= SOURCE_RANK[existing.sources[0].source];
  // A known start time beats source rank: never replace a timed start with an all-day one.
  const incomingWins =
    (ranksHigher && (incoming.allDay === existing.allDay || !incoming.allDay)) ||
    (existing.allDay && !incoming.allDay);
  const primary = incomingWins ? incoming : undefined;
  const winner = primary ?? existing;
  const other = primary ? existing : incoming;
  // Ends only carry across copies of the same kind: an all-day end (next local midnight UTC)
  // would make a timed evening show end before it starts.
  const borrowed = other.allDay === winner.allDay ? other.end : undefined;
  const end = winner.end ?? borrowed;
  return {
    ...existing,
    sources,
    title: primary?.title ?? existing.title,
    start: primary ? incoming.start : existing.start,
    end: end && Date.parse(end) > Date.parse(winner.start) ? end : undefined,
    allDay: primary ? incoming.allDay : existing.allDay,
    timezone: existing.timezone ?? incoming.timezone,
    description:
      (existing.description?.length ?? 0) >= (incoming.description?.length ?? 0)
        ? existing.description
        : incoming.description,
    category: existing.category === 'other' ? incoming.category : existing.category,
    genres: [...new Set([...existing.genres, ...incoming.genres])],
    performers: [...new Set([...existing.performers, ...incoming.performers])],
    priceMin: existing.priceMin ?? incoming.priceMin,
    priceMax: existing.priceMax ?? incoming.priceMax,
    currency: existing.currency ?? incoming.currency,
    imageUrl: existing.imageUrl ?? incoming.imageUrl,
    url: primary?.url ?? existing.url ?? incoming.url,
    venueName: existing.venueName ?? incoming.venue?.name,
    address: existing.address ?? incoming.venue?.address,
    lat: existing.lat ?? incoming.venue?.lat,
    lon: existing.lon ?? incoming.venue?.lon,
    updatedAt: now,
  };
}

export const storedComparable = (event: StoredEvent): Comparable => ({
  title: event.title,
  start: event.start,
  allDay: event.allDay,
  venueName: event.venueName,
  lat: event.lat,
  lon: event.lon,
});

/** Index for finding the stored event an incoming copy belongs to. */
export class EventIndex {
  private byRef = new Map<string, StoredEvent>();
  private byDay = new Map<string, StoredEvent[]>();

  constructor(events: Iterable<StoredEvent>) {
    for (const event of events) this.add(event);
  }

  private days(start: string) {
    const t = Date.parse(start);
    return [-1, 0, 1].map((d) => new Date(t + d * 86_400_000).toISOString().slice(0, 10));
  }

  add(event: StoredEvent) {
    for (const ref of event.sources) this.byRef.set(refKey(ref), event);
    const day = event.start.slice(0, 10);
    const list = this.byDay.get(day) ?? [];
    if (!list.includes(event)) list.push(event);
    this.byDay.set(day, list);
  }

  replace(previous: StoredEvent, next: StoredEvent) {
    const list = this.byDay.get(previous.start.slice(0, 10));
    if (list) list.splice(list.indexOf(previous), 1);
    this.add(next);
  }

  find(incoming: NormalizedEvent): StoredEvent | undefined {
    const exact = this.byRef.get(refKey(incoming.ref));
    if (exact) return exact;
    const target = comparable(incoming);
    for (const day of this.days(incoming.start)) {
      const match = this.byDay.get(day)?.find(
        (e) =>
          // Ticketing APIs and iCal UIDs never list one show twice: two of their ids are two
          // shows (e.g. 7 and 9:30 PM sets). Google Events and page ids are built from titles
          // and times, which change, so those may still match a copy from the same source.
          !(
            STABLE_ID_SOURCES.has(incoming.ref.source) &&
            e.sources.some((s) => s.source === incoming.ref.source)
          ) && isSameEvent(storedComparable(e), target),
      );
      if (match) return match;
    }
    return undefined;
  }
}
