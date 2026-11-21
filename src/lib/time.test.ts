import { describe, expect, it } from 'vitest';
import { endedBefore, parseSourceDateTime, zonedToUtc, zoneOffsetMinutes } from './time';

describe('zonedToUtc', () => {
  it('converts wall-clock time in a zone to UTC', () => {
    expect(zonedToUtc('2026-11-23T20:00', 'America/Chicago').toISOString()).toBe(
      '2026-11-24T02:00:00.000Z',
    );
    expect(zonedToUtc('2026-07-04T20:00:00', 'America/Chicago').toISOString()).toBe(
      '2026-07-05T01:00:00.000Z',
    );
    expect(zonedToUtc('2026-11-23T20:00', 'Europe/London').toISOString()).toBe(
      '2026-11-23T20:00:00.000Z',
    );
  });

  it('handles the DST change days', () => {
    // US clocks fall back on 2026-11-01 and spring forward on 2026-03-08.
    expect(zonedToUtc('2026-11-01T12:00', 'America/New_York').toISOString()).toBe(
      '2026-11-01T17:00:00.000Z',
    );
    expect(zonedToUtc('2026-03-08T12:00', 'America/New_York').toISOString()).toBe(
      '2026-03-08T16:00:00.000Z',
    );
  });

  it('rejects malformed input', () => {
    expect(() => zonedToUtc('next tuesday', 'UTC')).toThrow();
  });
});

describe('zoneOffsetMinutes', () => {
  it('returns the signed offset', () => {
    expect(zoneOffsetMinutes(new Date('2026-01-15T12:00:00Z'), 'America/Chicago')).toBe(-360);
    expect(zoneOffsetMinutes(new Date('2026-01-15T12:00:00Z'), 'Asia/Kolkata')).toBe(330);
  });
});

describe('parseSourceDateTime', () => {
  it('keeps explicit offsets and applies the fallback zone otherwise', () => {
    expect(parseSourceDateTime('2026-12-01T19:00:00-06:00', 'UTC')?.toISOString()).toBe(
      '2026-12-02T01:00:00.000Z',
    );
    expect(parseSourceDateTime('2026-12-01T19:00', 'America/Chicago')?.toISOString()).toBe(
      '2026-12-02T01:00:00.000Z',
    );
    expect(parseSourceDateTime('2026-12-01', 'America/Chicago')?.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(parseSourceDateTime('soon', 'UTC')).toBeNull();
  });
});

describe('endedBefore', () => {
  const day = (iso: string) => new Date(iso);
  it('keeps an all-day event until its local day is over', () => {
    const event = { start: day('2026-11-20T00:00:00Z'), allDay: true };
    // 4 PM in Los Angeles on Nov 19 and on Nov 20, and 1 AM on Nov 21.
    expect(endedBefore(event, day('2026-11-20T00:00:00Z'), 'America/Los_Angeles')).toBe(false);
    expect(endedBefore(event, day('2026-11-21T00:00:00Z'), 'America/Los_Angeles')).toBe(false);
    expect(endedBefore(event, day('2026-11-21T09:00:00Z'), 'America/Los_Angeles')).toBe(true);
    // Late on Nov 20 in Tokyo is already Nov 21 there.
    expect(endedBefore(event, day('2026-11-20T16:00:00Z'), 'Asia/Tokyo')).toBe(true);
  });

  it('uses an exclusive end for multi-day events', () => {
    const fest = {
      start: day('2026-12-05T00:00:00Z'),
      end: day('2026-12-08T00:00:00Z'),
      allDay: true,
    };
    expect(endedBefore(fest, day('2026-12-08T03:00:00Z'), 'America/Chicago')).toBe(false);
    expect(endedBefore(fest, day('2026-12-08T07:00:00Z'), 'America/Chicago')).toBe(true);
  });

  it('compares timed events by instant', () => {
    const show = { start: day('2026-11-20T02:00:00Z'), allDay: false };
    expect(endedBefore(show, day('2026-11-20T01:59:00Z'), 'UTC')).toBe(false);
    expect(endedBefore(show, day('2026-11-20T02:01:00Z'), 'UTC')).toBe(true);
  });
});

describe('zero-length ends', () => {
  it('treats an end equal to the start as no end', () => {
    const start = new Date('2026-11-20T00:00:00Z');
    expect(
      endedBefore(
        { start, end: start, allDay: true },
        new Date('2026-11-20T18:00:00Z'),
        'America/Chicago',
      ),
    ).toBe(false);
  });
});
