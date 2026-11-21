import type { Category } from '@/lib/events/model';

export const CATEGORY_LABELS: Record<Category, string> = {
  music: 'Music',
  theatre: 'Theatre & dance',
  comedy: 'Comedy',
  sports: 'Sports',
  arts: 'Arts & talks',
  family: 'Family',
  film: 'Film',
  food: 'Food & drink',
  community: 'Community',
  other: 'Other',
};

interface When {
  start: string;
  end?: string;
  allDay: boolean;
  timezone?: string;
}

/** "Sat, Nov 21 · 8:00 PM" in the event's own zone (or the home zone). */
export function formatWhen(event: When, homeZone: string): string {
  const start = new Date(event.start);
  if (event.allDay) {
    const day = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const end = event.end ? new Date(Date.parse(event.end) - 1) : undefined;
    return end && end.toISOString().slice(0, 10) !== event.start.slice(0, 10)
      ? `${day.format(start)} – ${day.format(end)}`
      : `${day.format(start)} · All day`;
  }
  const timeZone = event.timezone ?? homeZone;
  const date = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone,
  });
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone });
  const zoneNote =
    timeZone !== homeZone ? ` (${timeZone.split('/').pop()?.replace(/_/g, ' ')})` : '';
  return `${date.format(start)} · ${time.format(start)}${zoneNote}`;
}

export function formatPrice(min?: number, max?: number, currency = 'USD'): string | undefined {
  if (min === undefined && max === undefined) return undefined;
  if (min === 0 && (max === undefined || max === 0)) return 'Free';
  // Venue pages sometimes give "$" or "US Dollars"; fall back rather than throw while rendering.
  const code = /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : 'USD';
  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: code,
    maximumFractionDigits: 0,
  });
  if (min !== undefined && max !== undefined && max > min)
    return `${money.format(min)}–${money.format(max)}`;
  return `From ${money.format(min ?? max!)}`;
}

export const SOURCE_LABELS: Record<string, string> = {
  ticketmaster: 'Ticketmaster',
  seatgeek: 'SeatGeek',
  serpapi: 'Google Events',
  ical: 'Venue calendar',
  jsonld: 'Venue website',
  eventbrite: 'Eventbrite',
};
