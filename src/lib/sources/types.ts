import type { NormalizedEvent, SourceId, VenueSource } from '@/lib/events/model';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AreaQuery {
  lat: number;
  lon: number;
  radiusKm: number;
  from: Date;
  to: Date;
  /** Home time zone, used when a source gives wall-clock times without an offset. */
  timezone: string;
  /** Human-readable place name for text searches, e.g. "Austin, TX". */
  label: string;
}

export interface VenueQuery {
  source: VenueSource;
  /** The venue as stored, so feeds that omit venue details still place events there. */
  venue: { id: string; name: string; address?: string; lat?: number; lon?: number };
  from: Date;
  to: Date;
  timezone: string;
}

export interface SourceResult {
  events: NormalizedEvent[];
  /** Paid or capped API calls this run made. */
  calls: number;
}

export interface DiscoverySource {
  id: SourceId;
  discover(query: AreaQuery): Promise<SourceResult>;
}

export interface VenueFeedSource {
  id: SourceId;
  /** The venue-source type this adapter reads. */
  handles: VenueSource['type'];
  venueEvents(query: VenueQuery): Promise<SourceResult>;
}

export interface VenueSearchResult {
  name: string;
  address?: string;
  lat?: number;
  lon?: number;
  timezone?: string;
  website?: string;
  source: VenueSource;
}

export interface VenueSearchSource {
  id: SourceId;
  searchVenues(query: { text: string; lat: number; lon: number }): Promise<VenueSearchResult[]>;
}
