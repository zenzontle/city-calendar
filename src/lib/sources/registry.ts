import type { Preferences } from '@/lib/events/model';
import { geocode, type Place } from '@/lib/geocode';
import type { IngestDeps } from '@/lib/ingest/ingest';
import { eventbrite } from './eventbrite';
import { fixtureFetch } from './fixtures';
import { icalFeed } from './ical';
import { jsonLdPage } from './jsonld';
import { seatgeek } from './seatgeek';
import { serpapi } from './serpapi';
import { ticketmaster } from './ticketmaster';
import type { DiscoverySource, FetchLike, VenueFeedSource, VenueSearchSource } from './types';

export interface Sources {
  fetchImpl: FetchLike;
  discovery: DiscoverySource[];
  venueFeeds: VenueFeedSource[];
  venueSearch: VenueSearchSource[];
  serpapi?: IngestDeps['serpapi'];
  geocode: (query: string) => Promise<Place[]>;
  /** Which optional sources have keys, for the Settings page. */
  configured: Record<'ticketmaster' | 'seatgeek' | 'serpapi' | 'eventbrite', boolean>;
}

export const serpQueries = (prefs: Preferences) =>
  [`events in ${prefs.home?.label ?? ''}`.trim(), ...prefs.serpQueries].filter(
    (q) => q !== 'events in',
  );

/** Builds the sources that have API keys. `EVENT_SOURCES_MODE=fixtures` uses recorded data. */
export function sourcesFromEnv(env: NodeJS.ProcessEnv = process.env): Sources {
  const fixtures = env.EVENT_SOURCES_MODE === 'fixtures';
  const fetchImpl: FetchLike = fixtures ? fixtureFetch() : fetch;
  const key = (name: string) => (fixtures ? 'fixture' : env[name]?.trim() || undefined);

  const tmKey = key('TICKETMASTER_API_KEY');
  const sgKey = key('SEATGEEK_CLIENT_ID');
  const serpKey = key('SERPAPI_API_KEY');
  const ebToken = key('EVENTBRITE_TOKEN');

  const tm = tmKey ? ticketmaster(tmKey, fetchImpl) : undefined;
  const sg = sgKey ? seatgeek(sgKey, fetchImpl) : undefined;

  return {
    fetchImpl,
    discovery: [tm, sg].filter((s) => !!s),
    venueFeeds: [
      icalFeed(fetchImpl),
      jsonLdPage(fetchImpl),
      ...(tm ? [tm] : []),
      ...(sg ? [sg] : []),
      ...(ebToken ? [eventbrite(ebToken, fetchImpl)] : []),
    ],
    venueSearch: [tm, sg].filter((s) => !!s),
    serpapi: serpKey
      ? (budget, prefs, onCall) =>
          serpapi(serpKey, fetchImpl, { queries: serpQueries(prefs), maxCalls: budget, onCall })
      : undefined,
    geocode: (query) => geocode(query, fetchImpl),
    configured: {
      ticketmaster: !!tmKey,
      seatgeek: !!sgKey,
      serpapi: !!serpKey,
      eventbrite: !!ebToken,
    },
  };
}
