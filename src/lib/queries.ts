import 'server-only';
import { z } from 'zod';
import { categorySchema } from '@/lib/events/model';
import { rankEvents, type EventFilter, type ScoredEvent } from '@/lib/relevance';
import { getStore } from '@/lib/store';
import { addDays } from '@/lib/time';

const bool = z
  .enum(['1', '0', 'true', 'false'])
  .optional()
  .transform((v) => v === '1' || v === 'true');

export const eventQuerySchema = z.object({
  from: z.iso.datetime().optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
  categories: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return undefined;
      const parsed = z.array(categorySchema).safeParse(v.split(',').filter(Boolean));
      if (!parsed.success) {
        ctx.addIssue({ code: 'custom', message: 'unknown category' });
        return z.NEVER;
      }
      return parsed.data;
    }),
  maxPrice: z.coerce.number().nonnegative().optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['relevance', 'date']).optional(),
  all: bool,
  starred: bool,
});
export type EventQuery = z.infer<typeof eventQuerySchema>;

export interface EventsResponse {
  events: ScoredEvent[];
  from: string;
  to: string;
  hasHome: boolean;
}

/** Events for the Discover and Map pages, filtered and ranked for the saved preferences. */
export async function queryEvents(query: EventQuery, now = new Date()): Promise<EventsResponse> {
  const store = getStore();
  const [prefs, venues, starred, feedback] = await Promise.all([
    store.getPreferences(),
    store.listVenues(),
    store.listStarred(),
    store.listFeedback(),
  ]);
  const from = query.from ? new Date(query.from) : now;
  const to = addDays(from, query.days ?? prefs.daysAhead);
  const events = await store.listEvents({ from, to });
  const filter: EventFilter = {
    from,
    to,
    categories: query.categories,
    maxPrice: query.maxPrice,
    radiusKm: prefs.radiusKm,
    showEverything: query.all,
    starredOnly: query.starred,
    text: query.q || undefined,
    sort: query.sort,
  };
  const ranked = rankEvents(events, filter, {
    prefs,
    followedVenueIds: new Set(venues.filter((v) => v.followed).map((v) => v.id)),
    feedback,
    starred,
  });
  return { events: ranked, from: from.toISOString(), to: to.toISOString(), hasHome: !!prefs.home };
}
