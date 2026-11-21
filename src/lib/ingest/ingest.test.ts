import { describe, expect, it } from 'vitest';
import type { NormalizedEvent, StoredEvent } from '@/lib/events/model';
import { fixtureFetch } from '@/lib/sources/fixtures';
import { icalFeed } from '@/lib/sources/ical';
import { jsonLdPage } from '@/lib/sources/jsonld';
import { seatgeek } from '@/lib/sources/seatgeek';
import { serpapi } from '@/lib/sources/serpapi';
import { ticketmaster } from '@/lib/sources/ticketmaster';
import { austinPrefs, NOW, tempStore } from '@/test/helpers';
import { isSameEvent, jaroWinkler, mergeInto, normalizeTitle, titlesMatch } from './dedup';
import { ingest, SERPAPI_MONTHLY_CAP, type IngestDeps } from './ingest';

const fetchImpl = fixtureFetch(() => NOW);

describe('dedup helpers', () => {
  it('scores string similarity', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 3);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
  });

  it('normalizes titles and matches listings of the same show', () => {
    expect(normalizeTitle('The Killers — LIVE in Concert (Tour 2026)')).toBe('killers');
    expect(titlesMatch('Khruangbin', 'Khruangbin: A LA SALA Tour')).toBe(true);
    expect(titlesMatch('Khruangbin', 'Hamilton')).toBe(false);
  });

  it('requires the same venue and a close start time', () => {
    const a = {
      title: 'Show',
      start: '2026-12-01T02:00:00Z',
      allDay: false,
      venueName: 'Moody Center',
      lat: 30.2817,
      lon: -97.7322,
    };
    expect(
      isSameEvent(a, { ...a, venueName: 'Moody Center ATX', lat: 30.2818, lon: -97.7321 }),
    ).toBe(true);
    expect(isSameEvent(a, { ...a, start: '2026-12-01T05:00:00Z' })).toBe(false);
    expect(isSameEvent(a, { ...a, venueName: 'Elsewhere', lat: 30.3, lon: -97.8 })).toBe(false);
    expect(
      isSameEvent(a, {
        ...a,
        start: '2026-11-30T00:00:00Z',
        allDay: true,
        lat: undefined,
        lon: undefined,
      }),
    ).toBe(true);
  });

  it('keeps every source and never trades a known time for an all-day one', () => {
    const stored: StoredEvent = {
      id: 'e1',
      title: 'Show',
      start: '2026-12-01T02:00:00.000Z',
      allDay: false,
      category: 'music',
      genres: ['Rock'],
      performers: [],
      sources: [{ source: 'seatgeek', externalId: '1' }],
      updatedAt: NOW.toISOString(),
    };
    const incoming: NormalizedEvent = {
      ref: { source: 'ticketmaster', externalId: 'x', url: 'https://tm.example/x' },
      title: 'Show!',
      start: '2026-12-01T00:00:00.000Z',
      allDay: true,
      category: 'other',
      genres: ['Indie'],
      performers: ['Band'],
      priceMin: 20,
    };
    const merged = mergeInto(stored, incoming, NOW.toISOString());
    expect(merged.sources.map((s) => s.source)).toEqual(['ticketmaster', 'seatgeek']);
    expect(merged).toMatchObject({
      id: 'e1',
      start: stored.start,
      allDay: false,
      category: 'music',
      priceMin: 20,
    });
    expect(merged.genres).toEqual(['Rock', 'Indie']);
  });
});

async function setup(overrides: Partial<IngestDeps> = {}) {
  const store = await tempStore();
  await store.savePreferences(austinPrefs());
  const geocoded: string[] = [];
  const deps: IngestDeps = {
    store,
    discovery: [ticketmaster('k', fetchImpl), seatgeek('k', fetchImpl)],
    venueFeeds: [icalFeed(fetchImpl), jsonLdPage(fetchImpl)],
    serpapi: (budget, prefs, onCall) =>
      serpapi('k', fetchImpl, {
        queries: [`events in ${prefs.home!.label}`],
        maxCalls: budget,
        onCall,
        now: () => NOW,
      }),
    geocode: async (q) => {
      geocoded.push(q);
      return [{ lat: 30.2672, lon: -97.7431, label: 'Austin' }];
    },
    now: () => NOW,
    ...overrides,
  };
  return { store, deps, geocoded };
}

describe('ingest', () => {
  it('merges the same show from three sources into one event', async () => {
    const { store, deps } = await setup();
    const summary = await ingest(deps);
    expect(summary.sources.every((s) => !s.error)).toBe(true);
    const events = await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') });
    const khruangbin = events.filter((e) => /khruangbin/i.test(e.title));
    expect(khruangbin).toHaveLength(1);
    expect(khruangbin[0].sources.map((s) => s.source)).toEqual([
      'ticketmaster',
      'seatgeek',
      'serpapi',
    ]);
    expect(khruangbin[0].title).toBe('Khruangbin: A LA SALA Tour');
    // 3 TM + 1 more SG + 2 more Google (Trail of Lights, studio tour).
    expect(events).toHaveLength(6);
    expect(summary).toMatchObject({ fetched: 8, created: 6 });
  });

  it('keeps ids stable and creates nothing new on a second run', async () => {
    const { store, deps } = await setup();
    await ingest(deps);
    const first = (await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') }))
      .map((e) => e.id)
      .sort();
    const again = await ingest({ ...deps, now: () => new Date(NOW.getTime() + 3_600_000) });
    const second = (await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') }))
      .map((e) => e.id)
      .sort();
    expect(second).toEqual(first);
    expect(again.created).toBe(0);
  });

  it('places Google events at known venues before geocoding', async () => {
    const { store, deps, geocoded } = await setup();
    await ingest(deps);
    // Moody Center is known from Ticketmaster; only the other two venues are looked up.
    expect(geocoded).not.toContain(expect.stringMatching(/^Moody Center/));
    const venues = await store.listVenues();
    expect(venues.filter((v) => /moody center/i.test(v.name))).toHaveLength(1);
  });

  it('respects the SerpApi monthly cap and weekly interval', async () => {
    const { store, deps } = await setup();
    await ingest(deps);
    expect((await store.getUsage('serpapi', '2026-11')).calls).toBe(1);
    // A run the next day skips Google Events: it ran less than six days ago.
    const next = await ingest({ ...deps, now: () => new Date(NOW.getTime() + 86_400_000) });
    expect(next.sources.some((s) => s.source === 'serpapi')).toBe(false);

    await store.recordUsage('serpapi', '2026-11', SERPAPI_MONTHLY_CAP, '2026-11-01T00:00:00Z');
    const capped = await ingest({ ...deps, now: () => new Date('2026-11-28T00:00:00Z') });
    expect(capped.sources.some((s) => s.source === 'serpapi')).toBe(false);
  });

  it('pulls followed venues and links their events', async () => {
    const { store, deps } = await setup({ discovery: [], serpapi: undefined });
    await store.saveVenues([
      {
        id: 'lantern',
        name: 'The Lantern Room',
        lat: 30.27,
        lon: -97.736,
        followed: true,
        externalIds: {},
        sources: [
          { type: 'ical', url: 'https://fixtures.example.com/calendar.ics' },
          { type: 'jsonld', url: 'https://fixtures.example.com/events' },
        ],
      },
    ]);
    const summary = await ingest(deps);
    expect(summary.sources.map((s) => s.source)).toEqual([
      'ical · The Lantern Room',
      'jsonld · The Lantern Room',
    ]);
    const events = await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') });
    expect(events.length).toBeGreaterThanOrEqual(6);
    expect(events.every((e) => e.venueId === 'lantern')).toBe(true);
  });

  it('reports a failing source without losing the others', async () => {
    const broken = {
      id: 'seatgeek' as const,
      discover: async () => Promise.reject(new Error('boom')),
    };
    const { store, deps } = await setup({
      discovery: [ticketmaster('k', fetchImpl), broken],
      serpapi: undefined,
    });
    const summary = await ingest(deps);
    expect(summary.sources.find((s) => s.source === 'seatgeek')?.error).toBe('boom');
    expect(
      (await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') })).length,
    ).toBe(3);
  });

  it('prunes past events but keeps starred ones', async () => {
    const { store, deps } = await setup({ serpapi: undefined });
    await ingest(deps);
    const events = await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') });
    const starred = events[0];
    await store.setStarred(starred.id, true);
    const later = new Date('2027-02-01T00:00:00Z');
    await ingest({ ...deps, discovery: [], now: () => later });
    const remaining = await store.listStarredEvents();
    expect(remaining.map((e) => e.id)).toEqual([starred.id]);
    expect(await store.listEvents({ from: NOW, to: later })).toHaveLength(1);
  });

  it('needs a home location', async () => {
    const { store, deps } = await setup();
    await store.savePreferences(austinPrefs({ home: null }));
    await expect(ingest(deps)).rejects.toThrow(/home location/);
  });
});

describe('review regressions', () => {
  const show = (id: string, start: string): NormalizedEvent => ({
    ref: { source: 'ticketmaster', externalId: id },
    title: 'Comedy Night',
    start,
    allDay: false,
    venue: { name: 'Cap City Comedy', lat: 30.39, lon: -97.72 },
    category: 'comedy',
    genres: [],
    performers: [],
  });
  const fixed = (events: NormalizedEvent[]) => ({
    id: 'ticketmaster' as const,
    discover: async () => ({ events, calls: 1 }),
  });

  it('keeps two sets of the same show from one source apart', async () => {
    const { store, deps } = await setup({
      discovery: [
        fixed([show('a', '2026-11-25T01:00:00.000Z'), show('b', '2026-11-25T03:30:00.000Z')]),
      ],
      serpapi: undefined,
    });
    await ingest(deps);
    const events = await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') });
    expect(events.map((e) => e.start).sort()).toEqual([
      '2026-11-25T01:00:00.000Z',
      '2026-11-25T03:30:00.000Z',
    ]);
  });

  it('records SerpApi calls spent before a failure', async () => {
    const { store, deps } = await setup({ discovery: [] });
    const fullPage = {
      events_results: Array.from({ length: 10 }, (_, i) => ({
        title: `Event ${i}`,
        date: { start_date: 'Nov 25', when: 'Nov 25, 8 PM' },
      })),
    };
    // The first page is full, so a second page is requested, and that one fails.
    const failingSecondPage: typeof fetchImpl = async (input) =>
      new URL(String(input)).searchParams.get('start') === '0'
        ? Response.json(fullPage)
        : new Response('unavailable', { status: 503 });
    const summary = await ingest({
      ...deps,
      serpapi: (budget, _prefs, onCall) =>
        serpapi('k', failingSecondPage, {
          queries: ['events in Austin'],
          maxCalls: budget,
          onCall,
          now: () => NOW,
        }),
    });
    expect(summary.sources.find((s) => s.source === 'serpapi')?.error).toMatch(/503/);
    expect(await store.getUsage('serpapi', '2026-11')).toEqual({
      calls: 1,
      lastRunAt: NOW.toISOString(),
    });
  });

  it('keeps the SerpApi interval across a month boundary', async () => {
    const { store, deps } = await setup();
    await store.recordUsage('serpapi', '2026-11', 2, '2026-11-29T12:00:00.000Z');
    const summary = await ingest({ ...deps, now: () => new Date('2026-12-01T12:00:00Z') });
    expect(summary.sources.some((s) => s.source === 'serpapi')).toBe(false);
  });
});

describe('review round 3 ingest regressions', () => {
  it('drops malformed events instead of storing them', async () => {
    const bad: NormalizedEvent = {
      ref: { source: 'ticketmaster', externalId: 'bad' },
      title: 'Bad coordinates',
      start: '2026-11-25T01:00:00.000Z',
      allDay: false,
      venue: { name: 'Nowhere', lat: -97.74, lon: 300 },
      category: 'other',
      genres: [],
      performers: [],
    };
    const { store, deps } = await setup({
      discovery: [{ id: 'ticketmaster', discover: async () => ({ events: [bad], calls: 1 }) }],
      serpapi: undefined,
    });
    await ingest(deps);
    // Reads still work, and the bad record was not saved.
    expect(await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') })).toEqual([]);
    expect(await store.listVenues()).toEqual([]);
  });

  it('moves events off a removed venue on the next ingest', async () => {
    const { store, deps } = await setup({ serpapi: undefined });
    await ingest(deps);
    const [event] = (
      await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') })
    ).filter((e) => e.title === 'Hamilton');
    await store.saveEvents([{ ...event, venueId: 'v-removed' }]);
    await ingest(deps);
    const again = await store.getEvent(event.id);
    expect(again?.venueId).not.toBe('v-removed');
    expect((await store.listVenues()).some((v) => v.id === again?.venueId)).toBe(true);
  });
});

describe('review round 4 ingest regressions', () => {
  it('matches long-running events that started weeks ago', async () => {
    const exhibit: NormalizedEvent = {
      ref: { source: 'ical', externalId: 'exhibit' },
      title: 'Big Exhibit',
      start: '2026-10-01T00:00:00.000Z',
      end: '2027-01-15T00:00:00.000Z',
      allDay: true,
      venue: { name: 'Museum', lat: 30.28, lon: -97.74 },
      category: 'arts',
      genres: [],
      performers: [],
    };
    const google: NormalizedEvent = {
      ...exhibit,
      ref: { source: 'serpapi', externalId: 'g-exhibit', url: 'https://example.org/exhibit' },
    };
    const run = (events: NormalizedEvent[]) => ({
      id: 'ticketmaster' as const,
      discover: async () => ({ events, calls: 0 }),
    });
    const { store, deps } = await setup({
      discovery: [run([exhibit, google])],
      serpapi: undefined,
    });
    await ingest(deps);
    await ingest({ ...deps, discovery: [run([exhibit])] });
    const events = await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') });
    expect(events).toHaveLength(1);
    expect(events[0].sources.map((s) => s.source).sort()).toEqual(['ical', 'serpapi']);
  });
});

describe('review round 5 ingest regressions', () => {
  it('merges a renamed Google Events listing into the same show', async () => {
    const listing = (title: string): NormalizedEvent => ({
      ref: { source: 'serpapi', externalId: title },
      title,
      start: '2026-11-24T02:00:00.000Z',
      allDay: false,
      venue: { name: 'Moody Center', lat: 30.2817, lon: -97.7322 },
      category: 'music',
      genres: [],
      performers: [],
    });
    const run = (event: NormalizedEvent) => ({
      id: 'ticketmaster' as const,
      discover: async () => ({ events: [event], calls: 0 }),
    });
    const { store, deps } = await setup({
      discovery: [run(listing('Khruangbin: A LA SALA Tour'))],
      serpapi: undefined,
    });
    await ingest(deps);
    await ingest({ ...deps, discovery: [run(listing('Khruangbin – A La Sala Tour 2026'))] });
    expect(
      await store.listEvents({ from: NOW, to: new Date('2026-12-31T00:00:00Z') }),
    ).toHaveLength(1);
  });
});

describe('merging all-day and timed copies', () => {
  const allDay: StoredEvent = {
    id: 'market',
    title: 'Holiday Market',
    start: '2026-11-21T00:00:00.000Z',
    end: '2026-11-22T00:00:00.000Z',
    allDay: true,
    category: 'community',
    genres: [],
    performers: [],
    sources: [{ source: 'ical', externalId: 'market' }],
    updatedAt: NOW.toISOString(),
  };
  const timed: NormalizedEvent = {
    ref: { source: 'ticketmaster', externalId: 'tm-market' },
    title: 'Holiday Market',
    start: '2026-11-22T01:00:00.000Z',
    allDay: false,
    category: 'community',
    genres: [],
    performers: [],
  };

  it('does not give the timed event the all-day end', () => {
    const merged = mergeInto(allDay, timed, NOW.toISOString());
    expect(merged).toMatchObject({ allDay: false, start: timed.start });
    expect(merged.end).toBeUndefined();
  });

  it('keeps a timed stored event when an all-day copy arrives', () => {
    const stored: StoredEvent = {
      ...allDay,
      start: timed.start,
      end: undefined,
      allDay: false,
      sources: [{ source: 'ticketmaster', externalId: 'tm-market' }],
    };
    const incoming: NormalizedEvent = {
      ...timed,
      ref: { source: 'ical', externalId: 'market' },
      start: allDay.start,
      end: allDay.end,
      allDay: true,
    };
    const merged = mergeInto(stored, incoming, NOW.toISOString());
    expect(merged).toMatchObject({ allDay: false, start: timed.start });
    expect(merged.end).toBeUndefined();
  });
});
