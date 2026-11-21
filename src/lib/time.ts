/** Offset of `timeZone` from UTC at `instant`, in minutes (e.g. -300 for New York in winter). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/**
 * Converts a wall-clock time in `timeZone` to a UTC instant. `local` is `YYYY-MM-DDTHH:mm[:ss]`.
 * Times skipped by a DST jump resolve to the later offset.
 */
export function zonedToUtc(local: string, timeZone: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(local);
  if (!match) throw new Error(`Not a local date-time: ${local}`);
  const [, y, mo, d, h, mi, s] = match;
  const guess = Date.UTC(+y, +mo - 1, +d, +h, +mi, s ? +s : 0);
  // Two passes settle the offset across DST transitions.
  let utc = guess - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  utc = guess - zoneOffsetMinutes(new Date(utc), timeZone) * 60_000;
  return new Date(utc);
}

/** True when the string names a time zone this runtime knows. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Parses an ISO date-time; strings without an offset are wall-clock time in `fallbackZone`. */
export function parseSourceDateTime(value: string, fallbackZone: string): Date | null {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return new Date(`${trimmed}T00:00:00Z`);
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) {
    try {
      return zonedToUtc(trimmed, fallbackZone);
    } catch {
      return null;
    }
  }
  return null;
}

export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

const DAY_MS = 86_400_000;

/** Midnight UTC of the calendar date `instant` falls on in `timeZone` (how all-day dates are stored). */
export function localDateMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'));
}

/**
 * True when an event is over by `instant`. All-day events are stored as midnight UTC of their
 * local dates with an exclusive end (one day when missing), so they are compared by date in
 * `timeZone`: an event dated today stays until the day is over there.
 */
export function endedBefore(
  event: { start: Date; end?: Date | null; allDay: boolean },
  instant: Date,
  timeZone: string,
): boolean {
  // Feeds sometimes repeat the start as the end (DTEND = DTSTART); that is no end at all.
  const end = event.end && event.end > event.start ? event.end : undefined;
  if (event.allDay) {
    const endExclusive = end ? end.getTime() : event.start.getTime() + DAY_MS;
    return endExclusive <= localDateMs(instant, timeZone);
  }
  return (end ?? event.start).getTime() < instant.getTime();
}
