import { describe, expect, it } from 'vitest';
import { NOW } from '@/test/helpers';
import { eventbrite } from './eventbrite';
import { fixtureFetch, readFixture } from './fixtures';
import { isPublicHttpUrl, plainText, safeUrl, SourceError } from './http';
import { icalFeed, parseIcal } from './ical';
import { parseJsonLdEvents } from './jsonld';
import { seatgeek } from './seatgeek';
import { parseGoogleWhen, serpapi } from './serpapi';
import { ticketmaster } from './ticketmaster';
import type { AreaQuery, FetchLike } from './types';

const fetchImpl = fixtureFetch(() => NOW);
const area: AreaQuery = {
  lat: 30.2672,
  lon: -97.7431,
  radiusKm: 40,
  from: NOW,
  to: new Date('2026-12-20T00:00:00Z'),
  timezone: 'America/Chicago',
  label: 'Austin, Texas',
};
const lantern = { id: 'v1', name: 'The Lantern Room', lat: 30.27, lon: -97.736 };

/** Records request URLs while answering from fixtures. */
function recording(): { fetch: FetchLike; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    fetch: (input, init) => {
      urls.push(String(input));
      return fetchImpl(input, init);
    },
  };
}

describe('ticketmaster', () => {
  it('searches by geohash and radius and normalizes events', async () => {
    const rec = recording();
    const { events, calls } = await ticketmaster('KEY', rec.fetch).discover(area);
    expect(calls).toBe(1);
    const url = new URL(rec.urls[0]);
    expect(url.searchParams.get('geoPoint')).toHaveLength(9);
    expect(url.searchParams.get('radius')).toBe('40');
    expect(url.searchParams.get('startDateTime')).toBe('2026-11-20T18:00:00Z');
    // The date-TBD event is skipped.
    expect(events.map((e) => e.title)).toEqual([
      'Khruangbin: A LA SALA Tour',
      'Austin FC vs. LA Galaxy',
      'Hamilton',
    ]);
    const [khr, , ham] = events;
    expect(khr).toMatchObject({
      start: '2026-11-24T02:00:00.000Z',
      allDay: false,
      timezone: 'America/Chicago',
      category: 'music',
      genres: ['Rock', 'Psychedelic'],
      performers: ['Khruangbin'],
      priceMin: 45,
      imageUrl: 'https://s1.ticketm.net/dam/a/khr_large.jpg',
      venue: { name: 'Moody Center', lat: 30.2817, lon: -97.7322, externalId: 'tmv-moody' },
    });
    expect(ham).toMatchObject({
      allDay: true,
      start: '2026-11-30T00:00:00.000Z',
      category: 'theatre',
    });
  });

  it('never includes the API key in errors', async () => {
    const failing: FetchLike = async () => new Response('nope', { status: 401 });
    const error = await ticketmaster('SECRET', failing)
      .discover(area)
      .catch((e) => e);
    expect(error).toBeInstanceOf(SourceError);
    expect(String(error.message)).not.toContain('SECRET');
  });
});

describe('seatgeek', () => {
  it('normalizes UTC times, venues and prices', async () => {
    const { events } = await seatgeek('ID', fetchImpl).discover(area);
    expect(events[0]).toMatchObject({
      title: 'Khruangbin',
      start: '2026-11-24T02:00:00.000Z',
      category: 'music',
      priceMin: 52,
      venue: { name: 'Moody Center ATX', externalId: '123' },
    });
    expect(events[1].category).toBe('comedy');
  });
});

describe('parseGoogleWhen', () => {
  const tz = 'America/Chicago';
  it('reads ranges that share a meridiem', () => {
    expect(parseGoogleWhen('Nov 22', 'Sun, Nov 22, 6 – 10 PM', NOW, tz)).toEqual({
      start: '2026-11-23T00:00:00.000Z',
      end: '2026-11-23T04:00:00.000Z',
      allDay: false,
    });
  });
  it('reads explicit minutes and next-day ends', () => {
    expect(parseGoogleWhen('Nov 27', 'Fri, Nov 27, 9:30 PM – 2 AM', NOW, tz)).toEqual({
      start: '2026-11-28T03:30:00.000Z',
      end: '2026-11-28T08:00:00.000Z',
      allDay: false,
    });
  });
  it('treats date ranges and dates without times as all-day', () => {
    expect(parseGoogleWhen('Dec 2', 'Dec 2 – 4', NOW, tz)).toEqual({
      start: '2026-12-02T00:00:00.000Z',
      allDay: true,
    });
    expect(parseGoogleWhen('Dec 2', undefined, NOW, tz)?.allDay).toBe(true);
  });
  it('rolls dates before yesterday into next year', () => {
    expect(parseGoogleWhen('Jan 3', 'Sat, Jan 3, 8 PM', NOW, tz)?.start).toBe(
      '2027-01-04T02:00:00.000Z',
    );
    expect(parseGoogleWhen('Nov 19', 'Nov 19, 8 PM', NOW, tz)?.start).toBe(
      '2026-11-20T02:00:00.000Z',
    );
  });
  it('returns null without a date', () => {
    expect(parseGoogleWhen(undefined, 'sometime', NOW, tz)).toBeNull();
  });
});

describe('serpapi', () => {
  it('spends no more calls than its budget', async () => {
    const rec = recording();
    const source = serpapi('KEY', rec.fetch, {
      queries: ['events in Austin', 'jazz in Austin'],
      maxCalls: 1,
      now: () => NOW,
    });
    const { events, calls } = await source.discover(area);
    expect(calls).toBe(1);
    expect(rec.urls).toHaveLength(1);
    expect(events.map((e) => e.title)).toContain('Trail of Lights');
    const tour = events.find((e) => e.title === 'East Austin Studio Tour');
    expect(tour?.allDay).toBe(true);
    expect(events.find((e) => e.title === 'Trail of Lights')?.venue).toEqual({
      name: 'Zilker Park',
      address: 'Zilker Park, 2100 Barton Springs Rd, Austin, TX',
    });
  });
});

describe('ical', () => {
  const ctx = {
    from: NOW,
    to: new Date('2026-12-20T00:00:00Z'),
    timezone: 'UTC',
    venue: lantern,
    feedUrl: 'https://fixtures.example.com/calendar.ics',
  };

  it('expands recurrences in the window, converts TZIDs, and skips cancelled events', () => {
    const events = parseIcal(readFixture('venue-calendar.ics', NOW), ctx);
    const brunches = events.filter((e) => e.title === 'Sunday Jazz Brunch');
    expect(brunches).toHaveLength(4);
    expect(brunches[0]).toMatchObject({
      start: '2026-11-21T17:00:00.000Z',
      end: '2026-11-21T20:00:00.000Z',
      timezone: 'America/Chicago',
      category: 'music',
      venue: { name: 'The Lantern Room', lat: 30.27 },
    });
    expect(new Set(brunches.map((b) => b.ref.externalId)).size).toBe(4);
    expect(events.find((e) => e.title === 'Holiday Market')).toMatchObject({
      allDay: true,
      start: '2026-12-02T00:00:00.000Z',
    });
    expect(events.some((e) => e.title === 'Cancelled Night')).toBe(false);
  });

  it('drops occurrences outside the window', () => {
    const events = parseIcal(readFixture('venue-calendar.ics', NOW), {
      ...ctx,
      to: new Date('2026-11-25T00:00:00Z'),
    });
    expect(events.map((e) => e.title)).toEqual(['Sunday Jazz Brunch']);
  });

  it('returns nothing for garbage', () => {
    expect(parseIcal('not a calendar', ctx)).toEqual([]);
  });

  it('refuses private feed addresses', async () => {
    const feed = icalFeed(fetchImpl);
    const error = await feed
      .venueEvents({
        source: { type: 'ical', url: 'http://127.0.0.1/cal.ics' },
        venue: lantern,
        from: NOW,
        to: ctx.to,
        timezone: 'UTC',
      })
      .catch((e) => e);
    expect(error).toBeInstanceOf(SourceError);
  });
});

describe('jsonld', () => {
  it('reads events from an ItemList, resolving relative URLs and local times', () => {
    const events = parseJsonLdEvents(readFixture('venue-events.html', NOW), {
      pageUrl: 'https://fixtures.example.com/events',
      timezone: 'America/Chicago',
      from: NOW,
      to: new Date('2026-12-20T00:00:00Z'),
      venue: lantern,
    });
    expect(events.map((e) => e.title)).toEqual(['Midnight Static', 'Open Mic Night']);
    expect(events[0]).toMatchObject({
      start: '2026-11-23T03:00:00.000Z',
      url: 'https://fixtures.example.com/events/midnight-static',
      performers: ['Midnight Static'],
      priceMin: 15,
      currency: 'USD',
      category: 'music',
      venue: { name: 'The Lantern Room', lat: 30.27, lon: -97.736 },
    });
    expect(events[1]).toMatchObject({
      start: '2026-11-30T01:00:00.000Z',
      end: '2026-11-30T04:00:00.000Z',
      priceMin: 0,
    });
  });
});

describe('eventbrite', () => {
  it('lists an organizer’s events with the token in a header', async () => {
    const seen: RequestInit[] = [];
    const spy: FetchLike = (input, init) => {
      seen.push(init ?? {});
      return fetchImpl(input, init);
    };
    const { events } = await eventbrite('TOKEN', spy).venueEvents({
      source: { type: 'eventbrite', organizerId: '12345678901' },
      venue: lantern,
      from: NOW,
      to: area.to,
      timezone: 'UTC',
    });
    expect((seen[0].headers as Record<string, string>).Authorization).toBe('Bearer TOKEN');
    expect(events[0]).toMatchObject({
      title: 'Vinyl Swap Meet',
      priceMin: 0,
      venue: { name: 'The Lantern Room' },
    });
  });
});

describe('http helpers', () => {
  it('allows only public http(s) URLs', () => {
    expect(isPublicHttpUrl('https://example.com/a')).toBe(true);
    for (const url of [
      'http://localhost:3000',
      'http://10.0.0.5',
      'http://192.168.1.1',
      'http://169.254.169.254/latest',
      'http://[::1]/',
      'file:///etc/passwd',
      'https://user:pw@example.com',
    ]) {
      expect(isPublicHttpUrl(url), url).toBe(false);
    }
  });

  it('rejects redirects to private hosts', async () => {
    const redirecting: FetchLike = async () =>
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
    const error = await icalFeed(redirecting)
      .venueEvents({
        source: { type: 'ical', url: 'https://example.com/cal.ics' },
        venue: lantern,
        from: NOW,
        to: area.to,
        timezone: 'UTC',
      })
      .catch((e) => e);
    expect(error.message).toMatch(/public/);
  });

  it('sanitizes URLs and text', () => {
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl('/x', 'https://example.com/a/')).toBe('https://example.com/x');
    expect(plainText('<p>Rock &amp; <b>roll</b></p>')).toBe('Rock & roll');
  });
});

describe('jsonld date-only ranges', () => {
  it('treats a date-only endDate as the last day', () => {
    const html = `<script type="application/ld+json">{"@type":"Festival","name":"Fest","startDate":"2026-12-05","endDate":"2026-12-07"}</script>`;
    const [fest] = parseJsonLdEvents(html, {
      pageUrl: 'https://fixtures.example.com/fest',
      timezone: 'America/Chicago',
      from: NOW,
      to: new Date('2026-12-31T00:00:00Z'),
      venue: lantern,
    });
    expect(fest).toMatchObject({
      allDay: true,
      start: '2026-12-05T00:00:00.000Z',
      end: '2026-12-08T00:00:00.000Z',
    });
  });
});

describe('review round 2 regressions', () => {
  it('finds current occurrences of a long-running series', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:trivia@example.com',
      'DTSTART;TZID=America/Chicago:20220104T190000',
      'DTEND;TZID=America/Chicago:20220104T210000',
      'RRULE:FREQ=WEEKLY',
      'SUMMARY:Trivia Night',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = parseIcal(ics, {
      from: NOW,
      to: new Date('2026-12-20T00:00:00Z'),
      timezone: 'UTC',
      venue: lantern,
      feedUrl: 'https://example.com/cal.ics',
    });
    expect(events.map((e) => e.start)).toEqual([
      '2026-11-25T01:00:00.000Z',
      '2026-12-02T01:00:00.000Z',
      '2026-12-09T01:00:00.000Z',
      '2026-12-16T01:00:00.000Z',
    ]);
  });

  it('ignores currency text that is not an ISO code', () => {
    const html = `<script type="application/ld+json">{"@type":"Event","name":"Show","startDate":"2026-12-05T20:00:00-06:00","offers":{"price":"10","priceCurrency":"$"}}</script>`;
    const [event] = parseJsonLdEvents(html, {
      pageUrl: 'https://example.com/',
      timezone: 'UTC',
      from: NOW,
      to: new Date('2026-12-31T00:00:00Z'),
      venue: lantern,
    });
    expect(event.currency).toBeUndefined();
    expect(event.priceMin).toBe(10);
  });
});

describe('review round 3 regressions', () => {
  it('expands recurring all-day events', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:market@example.com',
      'DTSTART;VALUE=DATE:20261101',
      'RRULE:FREQ=WEEKLY',
      'SUMMARY:Farmers Market',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:show@example.com',
      'DTSTART:20261125T020000Z',
      'SUMMARY:Late Show',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = parseIcal(ics, {
      from: NOW,
      to: new Date('2026-12-10T00:00:00Z'),
      timezone: 'UTC',
      venue: lantern,
      feedUrl: 'https://example.com/cal.ics',
    });
    expect(events.filter((e) => e.title === 'Farmers Market').map((e) => e.start)).toEqual([
      '2026-11-22T00:00:00.000Z',
      '2026-11-29T00:00:00.000Z',
      '2026-12-06T00:00:00.000Z',
    ]);
    expect(events.some((e) => e.title === 'Late Show')).toBe(true);
  });

  it('ignores out-of-range coordinates on venue pages', () => {
    const html = `<script type="application/ld+json">{"@type":"Event","name":"Show","startDate":"2026-12-05T20:00:00-06:00","location":{"name":"Hall","geo":{"latitude":-97.74,"longitude":30.27}}}</script>`;
    const [event] = parseJsonLdEvents(html, {
      pageUrl: 'https://example.com/',
      timezone: 'UTC',
      from: NOW,
      to: new Date('2026-12-31T00:00:00Z'),
      venue: lantern,
    });
    expect(event.venue).toMatchObject({ lat: lantern.lat, lon: lantern.lon });
  });
});

describe('review round 4 regressions', () => {
  it('treats trailing-dot private hosts as private', () => {
    expect(isPublicHttpUrl('http://localhost./x')).toBe(false);
    expect(isPublicHttpUrl('http://metadata.internal../x')).toBe(false);
    expect(isPublicHttpUrl('https://example.com./x')).toBe(true);
  });
});

describe('review round 5 regressions', () => {
  it('skips a cancelled occurrence of a recurring event', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:trivia@example.com',
      'DTSTART:20261125T010000Z',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'SUMMARY:Trivia Night',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:trivia@example.com',
      'RECURRENCE-ID:20261202T010000Z',
      'DTSTART:20261202T010000Z',
      'SUMMARY:Trivia Night',
      'STATUS:CANCELLED',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = parseIcal(ics, {
      from: NOW,
      to: new Date('2026-12-31T00:00:00Z'),
      timezone: 'UTC',
      venue: lantern,
      feedUrl: 'https://example.com/cal.ics',
    });
    expect(events.map((e) => e.start)).toEqual([
      '2026-11-25T01:00:00.000Z',
      '2026-12-09T01:00:00.000Z',
    ]);
  });
});

describe('all-day events at the window start', () => {
  it('keeps today’s all-day events from venue pages and feeds', () => {
    // 11:00 UTC on Nov 20 is still Nov 20 in Chicago.
    const from = new Date('2026-11-20T11:00:00Z');
    const html = `<script type="application/ld+json">{"@type":"Event","name":"Market","startDate":"2026-11-20"}</script>`;
    const jsonld = parseJsonLdEvents(html, {
      pageUrl: 'https://example.com/',
      timezone: 'America/Chicago',
      from,
      to: new Date('2026-12-31T00:00:00Z'),
      venue: lantern,
    });
    expect(jsonld.map((e) => e.title)).toEqual(['Market']);
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'X-WR-TIMEZONE:America/Chicago',
      'BEGIN:VEVENT',
      'UID:fair@example.com',
      'DTSTART;VALUE=DATE:20261120',
      'SUMMARY:Craft Fair',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:weekly@example.com',
      'DTSTART;VALUE=DATE:20261113',
      'DTEND;VALUE=DATE:20261114',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'SUMMARY:Weekly Market',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = parseIcal(ics, {
      from,
      to: new Date('2026-12-31T00:00:00Z'),
      timezone: 'UTC',
      venue: lantern,
      feedUrl: 'https://example.com/cal.ics',
    });
    expect(events.map((e) => [e.title, e.start])).toEqual(
      [
        ['Craft Fair', '2026-11-20T00:00:00.000Z'],
        ['Weekly Market', '2026-11-20T00:00:00.000Z'],
        ['Weekly Market', '2026-11-27T00:00:00.000Z'],
      ].sort((a, b) => (a[0] === b[0] ? 0 : a[0] < b[0] ? -1 : 1)),
    );
  });
});

describe('zero-length all-day iCal events', () => {
  it('keeps a one-day event whose DTEND equals DTSTART', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:market-day@example.com',
      'DTSTART;VALUE=DATE:20261120',
      'DTEND;VALUE=DATE:20261120',
      'SUMMARY:Market Day',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = parseIcal(ics, {
      from: new Date('2026-11-20T15:00:00Z'),
      to: new Date('2026-12-31T00:00:00Z'),
      timezone: 'America/Chicago',
      venue: lantern,
      feedUrl: 'https://example.com/cal.ics',
    });
    expect(events.map((e) => [e.title, e.start, e.end])).toEqual([
      ['Market Day', '2026-11-20T00:00:00.000Z', undefined],
    ]);
  });
});
