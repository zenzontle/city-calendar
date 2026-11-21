import type { Category, Preferences, StoredEvent } from '@/lib/events/model';
import { distanceKm } from '@/lib/geo';
import { endedBefore } from '@/lib/time';

export const WEIGHTS = {
  followedVenue: 50,
  artist: 40,
  category: 20,
  keyword: 10,
  feedbackStep: 5,
  learnedCap: 20,
} as const;

const words = (value: string) => value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Whole-word, case- and accent-insensitive match. */
export function containsTerm(haystack: string, term: string): boolean {
  const needle = words(term).trim();
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(words(haystack));
}

/** Terms 👍/👎 feedback learns weights for: the event's category and genres. */
export function feedbackTerms(event: Pick<StoredEvent, 'category' | 'genres'>): string[] {
  return [
    ...new Set([`category:${event.category}`, ...event.genres.map((g) => `genre:${words(g)}`)]),
  ];
}

/** New learned weights after a 👍 (+1) or 👎 (-1); undoing passes the opposite sign. */
export function applyFeedback(
  learned: Record<string, number>,
  event: Pick<StoredEvent, 'category' | 'genres'>,
  delta: number,
): Record<string, number> {
  const next = { ...learned };
  for (const term of feedbackTerms(event)) {
    const value = Math.max(
      -WEIGHTS.learnedCap,
      Math.min(WEIGHTS.learnedCap, (next[term] ?? 0) + delta * WEIGHTS.feedbackStep),
    );
    if (value === 0) delete next[term];
    else next[term] = value;
  }
  return next;
}

export interface Scored {
  score: number;
  hidden: boolean;
  reasons: string[];
  distanceKm?: number;
}

export interface ScoreContext {
  prefs: Preferences;
  followedVenueIds: ReadonlySet<string>;
  feedback: ReadonlyMap<string, number>;
}

export function scoreEvent(
  event: StoredEvent,
  { prefs, followedVenueIds, feedback }: ScoreContext,
): Scored {
  const text = [
    event.title,
    event.description ?? '',
    event.performers.join(' '),
    event.genres.join(' '),
  ].join(' \n ');
  const reasons: string[] = [];
  let score = 0;

  const blocked = prefs.blocked.find(
    (term) => containsTerm(text, term) || containsTerm(event.category, term),
  );
  if (blocked) return { score: -Infinity, hidden: true, reasons: [`Blocked: ${blocked}`] };
  if (feedback.get(event.id) === -1) {
    return { score: -Infinity, hidden: true, reasons: ['You marked this 👎'] };
  }

  if (event.venueId && followedVenueIds.has(event.venueId)) {
    score += WEIGHTS.followedVenue;
    reasons.push(`Followed venue: ${event.venueName ?? 'venue'}`);
  }
  const artist = prefs.artists.find(
    (a) => event.performers.some((p) => containsTerm(p, a)) || containsTerm(event.title, a),
  );
  if (artist) {
    score += WEIGHTS.artist;
    reasons.push(`Artist: ${artist}`);
  }
  if (prefs.categories.includes(event.category as Category)) {
    score += WEIGHTS.category;
    reasons.push(`Category: ${event.category}`);
  }
  const genreMatches = event.genres.filter((g) => prefs.categories.some((c) => containsTerm(g, c)));
  if (genreMatches.length) score += WEIGHTS.category * Math.min(genreMatches.length, 2);
  for (const keyword of prefs.keywords) {
    if (containsTerm(text, keyword)) {
      score += WEIGHTS.keyword;
      reasons.push(`Keyword: ${keyword}`);
    }
  }
  let learned = 0;
  for (const term of feedbackTerms(event)) learned += prefs.learned[term] ?? 0;
  if (learned) {
    score += learned;
    reasons.push(learned > 0 ? 'Similar to events you liked' : 'Similar to events you passed on');
  }
  if (feedback.get(event.id) === 1) {
    score += WEIGHTS.keyword;
    reasons.push('You marked this 👍');
  }

  const distance =
    prefs.home && event.lat !== undefined && event.lon !== undefined
      ? distanceKm(prefs.home, { lat: event.lat, lon: event.lon })
      : undefined;
  return { score, hidden: false, reasons, distanceKm: distance };
}

export interface EventFilter {
  from: Date;
  to: Date;
  categories?: Category[];
  maxPrice?: number | null;
  radiusKm?: number;
  /** Turns scoring off: no blocking, sort by date only. */
  showEverything?: boolean;
  starredOnly?: boolean;
  text?: string;
  sort?: 'relevance' | 'date';
}

export type ScoredEvent = StoredEvent & Scored & { starred: boolean; feedback: number };

export function rankEvents(
  events: StoredEvent[],
  filter: EventFilter,
  ctx: ScoreContext & { starred: ReadonlySet<string> },
): ScoredEvent[] {
  const toMs = filter.to.getTime();
  const out: ScoredEvent[] = [];
  for (const event of events) {
    const start = new Date(event.start);
    const end = event.end ? new Date(event.end) : undefined;
    if (start.getTime() > toMs) continue;
    if (endedBefore({ start, end, allDay: event.allDay }, filter.from, ctx.prefs.timezone))
      continue;
    const starred = ctx.starred.has(event.id);
    if (filter.starredOnly && !starred) continue;
    if (filter.categories?.length && !filter.categories.includes(event.category)) continue;
    if (filter.maxPrice != null && event.priceMin !== undefined && event.priceMin > filter.maxPrice)
      continue;
    if (
      filter.text &&
      !containsTerm(
        `${event.title} ${event.venueName ?? ''} ${event.performers.join(' ')}`,
        filter.text,
      )
    )
      continue;
    const scored = scoreEvent(event, ctx);
    if (
      filter.radiusKm !== undefined &&
      scored.distanceKm !== undefined &&
      scored.distanceKm > filter.radiusKm
    ) {
      // Followed venues and saved events stay visible even past the radius.
      if (!starred && !(event.venueId && ctx.followedVenueIds.has(event.venueId))) continue;
    }
    if (scored.hidden && !filter.showEverything && !starred) continue;
    out.push({
      ...event,
      ...scored,
      score: filter.showEverything ? 0 : scored.score,
      starred,
      feedback: ctx.feedback.get(event.id) ?? 0,
    });
  }
  const byDate = (a: ScoredEvent, b: ScoredEvent) => Date.parse(a.start) - Date.parse(b.start);
  return out.sort(
    filter.sort === 'date' || filter.showEverything
      ? byDate
      : (a, b) => b.score - a.score || byDate(a, b),
  );
}
