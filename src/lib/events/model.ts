import { z } from 'zod';

export const CATEGORIES = [
  'music',
  'theatre',
  'comedy',
  'sports',
  'arts',
  'family',
  'film',
  'food',
  'community',
  'other',
] as const;
export const categorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof categorySchema>;

export const SOURCE_IDS = [
  'ticketmaster',
  'seatgeek',
  'serpapi',
  'ical',
  'jsonld',
  'eventbrite',
] as const;
export const sourceIdSchema = z.enum(SOURCE_IDS);
export type SourceId = z.infer<typeof sourceIdSchema>;

/** Where one copy of an event came from. A merged event keeps every source's link. */
export const sourceRefSchema = z.object({
  source: sourceIdSchema,
  externalId: z.string().min(1),
  url: z.string().url().optional(),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

/** How the app pulls events for one followed venue. */
export const venueSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ticketmaster'), venueId: z.string().min(1) }),
  z.object({ type: z.literal('seatgeek'), venueId: z.string().min(1) }),
  z.object({ type: z.literal('ical'), url: z.string().url() }),
  z.object({ type: z.literal('jsonld'), url: z.string().url() }),
  z.object({ type: z.literal('eventbrite'), organizerId: z.string().min(1) }),
]);
export type VenueSource = z.infer<typeof venueSourceSchema>;

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

/** An event as a source adapter returns it, before dedup and storage. */
export const normalizedEventSchema = z.object({
  ref: sourceRefSchema,
  title: z.string().min(1),
  description: z.string().optional(),
  /** UTC instant, ISO 8601. For all-day events, midnight UTC of the local date. */
  start: z.string().datetime(),
  end: z.string().datetime().optional(),
  allDay: z.boolean().default(false),
  /** IANA zone the event happens in, when the source says. */
  timezone: z.string().optional(),
  venue: z
    .object({
      name: z.string().min(1),
      address: z.string().optional(),
      lat: latitude.optional(),
      lon: longitude.optional(),
      timezone: z.string().optional(),
      externalId: z.string().optional(),
    })
    .optional(),
  category: categorySchema.default('other'),
  genres: z.array(z.string()).default([]),
  performers: z.array(z.string()).default([]),
  priceMin: z.number().nonnegative().optional(),
  priceMax: z.number().nonnegative().optional(),
  currency: z.string().optional(),
  imageUrl: z.string().url().optional(),
  url: z.string().url().optional(),
});
export type NormalizedEvent = z.infer<typeof normalizedEventSchema>;
export type NormalizedEventInput = z.input<typeof normalizedEventSchema>;

export const storedEventSchema = normalizedEventSchema.omit({ ref: true, venue: true }).extend({
  id: z.string().min(1),
  sources: z.array(sourceRefSchema).min(1),
  venueId: z.string().optional(),
  venueName: z.string().optional(),
  address: z.string().optional(),
  lat: latitude.optional(),
  lon: longitude.optional(),
  updatedAt: z.string().datetime(),
});
export type StoredEvent = z.infer<typeof storedEventSchema>;

export const venueSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  address: z.string().optional(),
  lat: latitude.optional(),
  lon: longitude.optional(),
  timezone: z.string().optional(),
  website: z.string().url().optional(),
  followed: z.boolean().default(false),
  /** Feeds pulled for this venue while it is followed. */
  sources: z.array(venueSourceSchema).default([]),
  /** Ids other services use for this venue, keyed by source. */
  externalIds: z.partialRecord(sourceIdSchema, z.string()).default({}),
});
export type Venue = z.infer<typeof venueSchema>;

export const homeSchema = z.object({
  lat: latitude,
  lon: longitude,
  label: z.string().min(1).max(200),
});

const termList = z.array(z.string().trim().min(1).max(80)).max(100).default([]);

export const preferencesSchema = z.object({
  home: homeSchema.nullable().default(null),
  timezone: z.string().min(1).default('UTC'),
  radiusKm: z.number().min(1).max(300).default(40),
  daysAhead: z.number().int().min(1).max(365).default(60),
  categories: z.array(categorySchema).default([]),
  keywords: termList,
  blocked: termList,
  artists: termList,
  maxPrice: z.number().nonnegative().nullable().default(null),
  /** Extra Google Events searches, e.g. "jazz in Austin". "events in <home>" always runs. */
  serpQueries: z.array(z.string().trim().min(1).max(120)).max(5).default([]),
  feedIncludesFollowedVenues: z.boolean().default(true),
  /** Term weights learned from 👍/👎 feedback, keyed by lowercase genre or category. */
  learned: z.record(z.string(), z.number()).default({}),
});
export type Preferences = z.infer<typeof preferencesSchema>;

export const defaultPreferences = (): Preferences => preferencesSchema.parse({});
