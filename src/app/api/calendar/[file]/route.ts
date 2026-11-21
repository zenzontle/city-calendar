import { buildCalendar } from '@/lib/calendar/ics';
import { getStore } from '@/lib/store';
import { addDays } from '@/lib/time';
import { safeEqual, strongSecret } from '@/lib/utils/secrets';

export const dynamic = 'force-dynamic';

const notFound = () =>
  new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

/**
 * The subscribed calendar at /api/calendar/<CALENDAR_TOKEN>.ics: starred events, plus events at
 * followed venues when that preference is on. The token is the only protection.
 */
export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const token = process.env.CALENDAR_TOKEN;
  const { file } = await params;
  const supplied = file.replace(/\.ics$/i, '');
  if (!strongSecret(token) || !file.toLowerCase().endsWith('.ics') || !safeEqual(supplied, token)) {
    return notFound();
  }
  try {
    const store = getStore();
    const [prefs, starred, venues] = await Promise.all([
      store.getPreferences(),
      store.listStarredEvents(),
      store.listVenues(),
    ]);
    const events = new Map(starred.map((e) => [e.id, e]));
    if (prefs.feedIncludesFollowedVenues) {
      const followed = new Set(venues.filter((v) => v.followed).map((v) => v.id));
      const now = new Date();
      for (const event of await store.listEvents({
        from: now,
        to: addDays(now, prefs.daysAhead),
      })) {
        if (event.venueId && followed.has(event.venueId)) events.set(event.id, event);
      }
    }
    const body = buildCalendar([...events.values()], {
      name: 'City Calendar',
      host: new URL(request.url).host,
    });
    return new Response(body, {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="city-calendar.ics"',
        'Cache-Control': 'private, max-age=900',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch (error) {
    console.error(error);
    return new Response('Calendar unavailable', { status: 503 });
  }
}
