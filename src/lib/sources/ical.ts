import ICAL from 'ical.js';
import { categorize } from '@/lib/events/categories';
import type { NormalizedEvent } from '@/lib/events/model';
import { endedBefore, isValidTimeZone, zonedToUtc } from '@/lib/time';
import { getText, plainText, safeUrl } from './http';
import type { FetchLike, SourceResult, VenueFeedSource, VenueQuery } from './types';

const MAX_OCCURRENCES = 200;
/** Occurrences walked from DTSTART, past ones included (about 27 years of a daily event). */
const MAX_ITERATIONS = 10_000;

type IcalTime = InstanceType<typeof ICAL.Time>;

/** "America/Chicago", also from prefixed ids such as "/example.org/tzfile/America/Chicago". */
function ianaZone(tzid: string | undefined): string | undefined {
  if (!tzid) return undefined;
  if (isValidTimeZone(tzid) && tzid.includes('/')) return tzid;
  const tail = /([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/.exec(tzid)?.[1];
  return tail && isValidTimeZone(tail) ? tail : undefined;
}

function toUtc(time: IcalTime, tzidParam: string | undefined, fallbackZone: string): Date {
  if (time.zone === ICAL.Timezone.utcTimezone) return time.toJSDate();
  const local = time.toString().slice(0, 19);
  // IANA ids are converted with the runtime's tz data, which is fresher than embedded rules.
  const iana = ianaZone(tzidParam ?? time.zone?.tzid);
  if (iana) return zonedToUtc(local, iana);
  if (time.zone && time.zone !== ICAL.Timezone.localTimezone) return time.toJSDate();
  return zonedToUtc(local, fallbackZone);
}

function allDayStart(time: IcalTime) {
  return new Date(`${time.toString().slice(0, 10)}T00:00:00Z`);
}

export interface IcalContext {
  from: Date;
  to: Date;
  timezone: string;
  venue: { name: string; address?: string; lat?: number; lon?: number };
  feedUrl: string;
}

/** Parses an iCalendar feed, expanding recurring events inside the window. */
export function parseIcal(text: string, ctx: IcalContext): NormalizedEvent[] {
  let root: InstanceType<typeof ICAL.Component>;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    return [];
  }
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    ICAL.TimezoneService.register(tz);
  }
  const calendarZone = root.getFirstPropertyValue('x-wr-timezone');
  const zone =
    typeof calendarZone === 'string' && isValidTimeZone(calendarZone) ? calendarZone : ctx.timezone;

  const events: NormalizedEvent[] = [];
  const vevents = root.getAllSubcomponents('vevent');
  // Overrides of single occurrences (RECURRENCE-ID) replace the generated ones.
  const exceptions = vevents.filter((v) => v.hasProperty('recurrence-id'));
  for (const vevent of vevents) {
    if (vevent.hasProperty('recurrence-id')) continue;
    const event = new ICAL.Event(vevent);
    if (String(vevent.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED')
      continue;
    for (const ex of exceptions) {
      if (ex.getFirstPropertyValue('uid') === event.uid) event.relateException(ex);
    }

    const tzid = (prop: string) => {
      const value = vevent.getFirstProperty(prop)?.getParameter('tzid');
      return typeof value === 'string' ? value : undefined;
    };
    const startTzid = tzid('dtstart');
    const endTzid = tzid('dtend') ?? startTzid;

    const occurrences: { start: IcalTime; end?: IcalTime; title: string; key: string }[] = [];
    if (event.isRecurring()) {
      const iterator = event.iterator();
      for (
        let i = 0, next = iterator.next();
        next && i < MAX_ITERATIONS;
        i++, next = iterator.next()
      ) {
        if ((next.isDate ? allDayStart(next) : toUtc(next, startTzid, zone)) > ctx.to) break;
        const details = event.getOccurrenceDetails(next);
        const status = details.item.component.getFirstPropertyValue('status');
        if (String(status ?? '').toUpperCase() === 'CANCELLED') continue;
        // Old occurrences must not use up the cap, or long-running series never reach today.
        const occAllDay = details.startDate.isDate;
        const occStart = occAllDay
          ? allDayStart(details.startDate)
          : toUtc(details.startDate, startTzid, zone);
        const occEnd = details.endDate
          ? occAllDay
            ? allDayStart(details.endDate)
            : toUtc(details.endDate, endTzid, zone)
          : undefined;
        if (endedBefore({ start: occStart, end: occEnd, allDay: occAllDay }, ctx.from, zone))
          continue;
        occurrences.push({
          start: details.startDate,
          end: details.endDate,
          title: details.item.summary,
          key: `${event.uid}@${next.toString()}`,
        });
        if (occurrences.length >= MAX_OCCURRENCES) break;
      }
    } else if (event.startDate) {
      occurrences.push({
        start: event.startDate,
        end: event.endDate,
        title: event.summary,
        key: event.uid,
      });
    }

    const url = safeUrl(vevent.getFirstPropertyValue('url')) ?? safeUrl(ctx.feedUrl);
    const description = plainText(event.description);
    const categories = vevent
      .getAllProperties('categories')
      .flatMap((p) => p.getValues().map(String));
    for (const occ of occurrences) {
      if (!occ.title?.trim()) continue;
      const allDay = occ.start.isDate;
      const start = allDay ? allDayStart(occ.start) : toUtc(occ.start, startTzid, zone);
      const end = occ.end
        ? allDay
          ? allDayStart(occ.end)
          : toUtc(occ.end, endTzid, zone)
        : undefined;
      // Keep events still running at the start of the window.
      if (start > ctx.to || endedBefore({ start, end, allDay }, ctx.from, zone)) continue;
      events.push({
        ref: { source: 'ical', externalId: occ.key || `${occ.title}@${start.toISOString()}` },
        title: occ.title.trim(),
        description,
        start: start.toISOString(),
        end: end && end > start ? end.toISOString() : undefined,
        allDay,
        timezone: allDay ? undefined : (ianaZone(startTzid) ?? zone),
        venue: {
          name: ctx.venue.name,
          address: plainText(event.location, 300) ?? ctx.venue.address,
          lat: ctx.venue.lat,
          lon: ctx.venue.lon,
        },
        category: categorize(...categories, occ.title, description),
        genres: categories,
        performers: [],
        url,
      });
    }
  }
  return events;
}

export function icalFeed(fetchImpl: FetchLike = fetch): VenueFeedSource {
  return {
    id: 'ical',
    handles: 'ical',
    async venueEvents(q: VenueQuery): Promise<SourceResult> {
      if (q.source.type !== 'ical') return { events: [], calls: 0 };
      const text = await getText(fetchImpl, 'ical', q.source.url, {
        accept: 'text/calendar,*/*;q=0.5',
        publicOnly: true,
      });
      return {
        events: parseIcal(text, {
          from: q.from,
          to: q.to,
          timezone: q.timezone,
          venue: q.venue,
          feedUrl: q.source.url,
        }),
        calls: 0,
      };
    },
  };
}
