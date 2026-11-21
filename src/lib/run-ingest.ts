import 'server-only';
import { ingest } from '@/lib/ingest/ingest';
import { sourcesFromEnv } from '@/lib/sources/registry';
import { getStore } from '@/lib/store';

/** Runs an ingest with the sources configured in the environment. */
export function runIngest() {
  const sources = sourcesFromEnv();
  return ingest({
    store: getStore(),
    discovery: sources.discovery,
    venueFeeds: sources.venueFeeds,
    serpapi: sources.serpapi,
    geocode: sources.geocode,
  });
}
