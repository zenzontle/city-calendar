import { describe, expect, it } from 'vitest';
import { fixtureFetch } from '@/lib/sources/fixtures';
import { NOW } from '@/test/helpers';
import { calendarLinks, detectVenueSources, eventbriteOrganizers } from './detect';

describe('detectVenueSources', () => {
  it('finds the calendar feed, the events page and the Eventbrite organizer', async () => {
    const result = await detectVenueSources(
      'https://fixtures.example.com/',
      fixtureFetch(() => NOW),
    );
    expect(result).toEqual({
      name: 'The Lantern Room',
      address: '900 Red River St, Austin, TX',
      lat: 30.27,
      lon: -97.736,
      sources: [
        { type: 'ical', url: 'https://fixtures.example.com/calendar.ics' },
        { type: 'jsonld', url: 'https://fixtures.example.com/events' },
        { type: 'eventbrite', organizerId: '12345678901' },
      ],
    });
  });

  it('accepts a direct feed URL, including webcal://', async () => {
    const result = await detectVenueSources(
      'webcal://fixtures.example.com/calendar.ics',
      fixtureFetch(() => NOW),
    );
    expect(result.sources).toEqual([
      { type: 'ical', url: 'https://fixtures.example.com/calendar.ics' },
    ]);
  });

  it('refuses private addresses', async () => {
    await expect(detectVenueSources('http://localhost:3000', fixtureFetch())).rejects.toThrow(
      /public/,
    );
  });
});

describe('link helpers', () => {
  it('finds calendar links', () => {
    const html = `<a href="webcal://x.example/a.ics">Sub</a><a href="/events/?ical=1&amp;tribe">Export</a><a href="/about">About</a>`;
    expect(calendarLinks(html, 'https://x.example/')).toEqual([
      'https://x.example/a.ics',
      'https://x.example/events/?ical=1&tribe',
    ]);
  });

  it('finds Eventbrite organizers', () => {
    expect(
      eventbriteOrganizers('<a href="https://www.eventbrite.com/o/some-place-33445566778">'),
    ).toEqual(['33445566778']);
  });
});

describe('detected venue coordinates', () => {
  it('drops swapped or missing coordinates', async () => {
    const page = (geo: string) =>
      `<script type="application/ld+json">{"@type":"MusicVenue","name":"Hall","geo":${geo}}</script>`;
    const serve = (html: string) => async () =>
      new Response(html, { headers: { 'content-type': 'text/html' } });
    const swapped = await detectVenueSources(
      'https://hall.example/',
      serve(page('{"latitude":-97.74,"longitude":30.27}')),
    );
    expect(swapped.lat).toBeUndefined();
    const missing = await detectVenueSources(
      'https://hall.example/',
      serve(page('{"latitude":null,"longitude":null}')),
    );
    expect(missing.lat).toBeUndefined();
  });
});
