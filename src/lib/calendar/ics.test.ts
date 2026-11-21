import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import type { StoredEvent } from '@/lib/events/model';
import { NOW } from '@/test/helpers';
import { buildCalendar } from './ics';

const base: StoredEvent = {
  id: 'ticketmaster-abc',
  title: 'Khruangbin',
  description: 'All ages.',
  start: '2026-11-24T02:00:00.000Z',
  allDay: false,
  timezone: 'America/Chicago',
  category: 'music',
  genres: [],
  performers: [],
  sources: [
    { source: 'ticketmaster', externalId: '1', url: 'https://tm.example/1' },
    { source: 'seatgeek', externalId: '2', url: 'https://sg.example/2' },
  ],
  url: 'https://tm.example/1',
  venueName: 'Moody Center',
  address: '2001 Robert Dedman Dr, Austin, TX',
  updatedAt: NOW.toISOString(),
};

function parse(text: string) {
  const root = new ICAL.Component(ICAL.parse(text));
  return root.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
}

describe('buildCalendar', () => {
  it('writes timed events in UTC with a default length and every link', () => {
    const [event] = parse(buildCalendar([base], { name: 'City Calendar', host: 'example.com' }));
    expect(event.uid).toBe('ticketmaster-abc@example.com');
    expect(event.startDate.toJSDate().toISOString()).toBe('2026-11-24T02:00:00.000Z');
    expect(event.endDate.toJSDate().toISOString()).toBe('2026-11-24T04:00:00.000Z');
    expect(event.location).toBe('Moody Center, 2001 Robert Dedman Dr, Austin, TX');
    expect(event.description).toContain('https://sg.example/2');
    expect(event.description.match(/tm\.example/g)).toHaveLength(1);
  });

  it('writes all-day events as dates, whatever the server time zone', () => {
    const allDay = { ...base, id: 'x', start: '2026-11-30T00:00:00.000Z', allDay: true };
    const [event] = parse(buildCalendar([allDay], { name: 'City Calendar', host: 'example.com' }));
    expect(event.startDate.isDate).toBe(true);
    expect(event.startDate.toString()).toBe('2026-11-30');
    expect(event.endDate.toString()).toBe('2026-12-01');
  });
});
