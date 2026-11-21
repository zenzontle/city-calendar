import { describe, expect, it } from 'vitest';
import type { StoredEvent } from '@/lib/events/model';
import { austinPrefs, NOW } from '@/test/helpers';
import { applyFeedback, containsTerm, rankEvents, scoreEvent, WEIGHTS } from './relevance';

const event = (overrides: Partial<StoredEvent> = {}): StoredEvent => ({
  id: 'e1',
  title: 'Night Owls Jazz Quartet',
  start: '2026-11-25T02:00:00.000Z',
  allDay: false,
  category: 'music',
  genres: ['Jazz'],
  performers: ['Night Owls'],
  sources: [{ source: 'ticketmaster', externalId: '1' }],
  venueId: 'v1',
  venueName: 'Elephant Room',
  lat: 30.2655,
  lon: -97.7435,
  updatedAt: NOW.toISOString(),
  ...overrides,
});

const ctx = (prefs = austinPrefs(), extra: Partial<Parameters<typeof scoreEvent>[1]> = {}) => ({
  prefs,
  followedVenueIds: new Set<string>(),
  feedback: new Map<string, number>(),
  ...extra,
});

describe('containsTerm', () => {
  it('matches whole words, ignoring case and accents', () => {
    expect(containsTerm('Café Tacvba live', 'cafe')).toBe(true);
    expect(containsTerm('Jazzercise', 'jazz')).toBe(false);
    expect(containsTerm('R&B night', 'r&b')).toBe(true);
  });
});

describe('scoreEvent', () => {
  it('adds weights for followed venues, artists, categories and keywords', () => {
    const prefs = austinPrefs({
      categories: ['music'],
      artists: ['night owls'],
      keywords: ['quartet', 'polka'],
    });
    const scored = scoreEvent(event(), ctx(prefs, { followedVenueIds: new Set(['v1']) }));
    expect(scored.score).toBe(
      WEIGHTS.followedVenue + WEIGHTS.artist + WEIGHTS.category + WEIGHTS.keyword,
    );
    expect(scored.reasons).toEqual([
      'Followed venue: Elephant Room',
      'Artist: night owls',
      'Category: music',
      'Keyword: quartet',
    ]);
    expect(scored.distanceKm).toBeCloseTo(0.19, 1);
  });

  it('hides blocked terms and 👎 events', () => {
    expect(scoreEvent(event(), ctx(austinPrefs({ blocked: ['jazz'] }))).hidden).toBe(true);
    expect(scoreEvent(event(), ctx(austinPrefs({ blocked: ['music'] }))).hidden).toBe(true);
    expect(
      scoreEvent(event(), ctx(austinPrefs(), { feedback: new Map([['e1', -1]]) })).hidden,
    ).toBe(true);
  });

  it('learns from feedback, within a cap', () => {
    let learned: Record<string, number> = {};
    for (let i = 0; i < 10; i++) learned = applyFeedback(learned, event(), 1);
    expect(learned).toEqual({
      'category:music': WEIGHTS.learnedCap,
      'genre:jazz': WEIGHTS.learnedCap,
    });
    expect(applyFeedback({ 'genre:jazz': 5, 'category:music': 5 }, event(), -1)).toEqual({});
    const other = event({ id: 'e2', title: 'Another jazz night', performers: [] });
    expect(scoreEvent(other, ctx(austinPrefs({ learned }))).score).toBe(2 * WEIGHTS.learnedCap);
  });
});

describe('rankEvents', () => {
  const window = { from: NOW, to: new Date('2026-12-20T00:00:00Z') };
  const far = event({
    id: 'far',
    title: 'Dallas show',
    lat: 32.7767,
    lon: -96.797,
    venueId: 'dallas',
  });
  const cheap = event({
    id: 'cheap',
    title: 'Free comedy',
    category: 'comedy',
    genres: [],
    performers: [],
    priceMin: 0,
  });
  const pricey = event({
    id: 'pricey',
    title: 'Gala',
    category: 'arts',
    genres: [],
    performers: [],
    priceMin: 200,
    start: '2026-11-21T02:00:00.000Z',
  });
  const past = event({ id: 'past', start: '2026-11-01T02:00:00.000Z' });

  it('filters by date, radius, category and price; sorts by score then date', () => {
    const prefs = austinPrefs({ categories: ['comedy'] });
    const ranked = rankEvents(
      [event(), far, cheap, pricey, past],
      { ...window, radiusKm: 40 },
      { ...ctx(prefs), starred: new Set() },
    );
    expect(ranked.map((e) => e.id)).toEqual(['cheap', 'pricey', 'e1']);
    expect(
      rankEvents(
        [cheap, pricey],
        { ...window, maxPrice: 50 },
        { ...ctx(), starred: new Set() },
      ).map((e) => e.id),
    ).toEqual(['cheap']);
    expect(
      rankEvents(
        [cheap, pricey, event()],
        { ...window, categories: ['arts'] },
        { ...ctx(), starred: new Set() },
      ).map((e) => e.id),
    ).toEqual(['pricey']);
    expect(
      rankEvents(
        [event(), pricey],
        { ...window, sort: 'date' },
        { ...ctx(prefs), starred: new Set() },
      ).map((e) => e.id),
    ).toEqual(['pricey', 'e1']);
  });

  it('keeps followed venues past the radius, and starred events past blocks', () => {
    const base = {
      ...ctx(austinPrefs({ blocked: ['jazz'] }), { followedVenueIds: new Set(['dallas']) }),
      starred: new Set(['e1']),
    };
    const ranked = rankEvents([event(), far], { ...window, radiusKm: 40 }, base);
    expect(ranked.map((e) => e.id).sort()).toEqual(['e1']);
    const unblocked = { ...base, prefs: austinPrefs() };
    expect(
      rankEvents([event(), far], { ...window, radiusKm: 40 }, unblocked)
        .map((e) => e.id)
        .sort(),
    ).toEqual(['e1', 'far']);
  });

  it('shows everything chronologically when asked', () => {
    const ranked = rankEvents(
      [event(), pricey],
      { ...window, showEverything: true },
      { ...ctx(austinPrefs({ blocked: ['gala'] })), starred: new Set() },
    );
    expect(ranked.map((e) => [e.id, e.score])).toEqual([
      ['pricey', 0],
      ['e1', 0],
    ]);
  });
});

describe('all-day events in ranking', () => {
  it('shows an undated-end all-day event for the whole local day', () => {
    const allDay = event({
      id: 'market',
      start: '2026-11-20T00:00:00.000Z',
      allDay: true,
      end: undefined,
    });
    const la = austinPrefs({ timezone: 'America/Los_Angeles' });
    const rank = (from: string) =>
      rankEvents(
        [allDay],
        { from: new Date(from), to: new Date('2026-12-20T00:00:00Z') },
        { ...ctx(la), starred: new Set() },
      );
    // 4 PM in Los Angeles on Nov 20: still today.
    expect(rank('2026-11-21T00:00:00Z').map((e) => e.id)).toEqual(['market']);
    // 1 AM on Nov 21 in Los Angeles: over.
    expect(rank('2026-11-21T09:00:00Z')).toEqual([]);
  });
});
