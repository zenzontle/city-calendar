import ical, { ICalCalendarMethod } from 'ical-generator';
import type { StoredEvent } from '@/lib/events/model';

const DEFAULT_LENGTH_MS = 2 * 3_600_000;

/** Builds the subscribed calendar. UIDs are stable so Google updates events in place. */
export function buildCalendar(
  events: StoredEvent[],
  options: { name: string; host: string },
): string {
  const calendar = ical({
    name: options.name,
    prodId: { company: 'city-calendar', product: 'city-calendar', language: 'EN' },
    method: ICalCalendarMethod.PUBLISH,
    ttl: 6 * 3600,
  });
  for (const event of events) {
    const start = new Date(event.start);
    let end = event.end ? new Date(event.end) : undefined;
    if (event.allDay) {
      // All-day starts are midnight UTC of the local date; ical-generator writes DATE values.
      end = end && end > start ? end : new Date(start.getTime() + 86_400_000);
    } else if (!end || end <= start) {
      end = new Date(start.getTime() + DEFAULT_LENGTH_MS);
    }
    const links = event.sources.map((s) => s.url).filter((u): u is string => !!u);
    const description = [event.description, ...new Set([event.url, ...links].filter(Boolean))]
      .filter(Boolean)
      .join('\n\n');
    calendar.createEvent({
      id: `${event.id}@${options.host}`,
      start,
      end,
      allDay: event.allDay,
      summary: event.title,
      description: description || undefined,
      location: [event.venueName, event.address].filter(Boolean).join(', ') || undefined,
      url: event.url,
      lastModified: new Date(event.updatedAt),
      stamp: new Date(event.updatedAt),
    });
  }
  return calendar.toString();
}
