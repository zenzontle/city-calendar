import { z } from 'zod';
import { categorize } from '@/lib/events/categories';
import type { NormalizedEvent } from '@/lib/events/model';
import { stableHash } from '@/lib/hash';
import { zonedToUtc } from '@/lib/time';
import { getJson, plainText, safeUrl } from './http';
import type { AreaQuery, DiscoverySource, FetchLike, SourceResult } from './types';

const BASE = 'https://serpapi.com/search.json';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const result = z.object({
  title: z.string(),
  date: z.object({ start_date: z.string().optional(), when: z.string().optional() }).optional(),
  address: z.array(z.string()).optional(),
  link: z.string().optional(),
  description: z.string().optional(),
  venue: z.object({ name: z.string().optional() }).optional(),
  thumbnail: z.string().optional(),
  image: z.string().optional(),
  ticket_info: z.array(z.object({ link: z.string().optional() })).optional(),
});

const page = z.object({
  events_results: z.array(result).optional(),
  error: z.string().optional(),
});

type SerpEvent = z.infer<typeof result>;

const pad = (n: number) => String(n).padStart(2, '0');

/** "Dec 7" → month index and day. */
function monthDay(text: string): { month: number; day: number } | null {
  const match = /\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})\b/i.exec(text);
  if (!match) return null;
  const month = MONTHS.indexOf(match[1].toLowerCase());
  return month === -1 ? null : { month, day: Number(match[2]) };
}

interface ClockTime {
  hour: number;
  minute: number;
  meridiem?: 'am' | 'pm';
  /** Written with minutes or AM/PM, so it is a time and not a day number. */
  explicit: boolean;
}

function clockTimes(when: string): ClockTime[] {
  // Drop weekday and month-day text so day numbers are not read as hours.
  const stripped = when
    .replace(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?/gi, ' ')
    .replace(/\b(today|tomorrow|tonight)\b,?/gi, ' ')
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b,?/gi, ' ');
  const times: ClockTime[] = [];
  for (const m of stripped.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/gi)) {
    const hour = Number(m[1]);
    if (hour < 1 || hour > 12) continue;
    times.push({
      hour,
      minute: m[2] ? Number(m[2]) : 0,
      meridiem: m[3]?.toLowerCase() as ClockTime['meridiem'],
      explicit: !!(m[2] || m[3]),
    });
  }
  return times;
}

const to24 = ({ hour, minute }: ClockTime, meridiem: 'am' | 'pm') =>
  `${pad((hour % 12) + (meridiem === 'pm' ? 12 : 0))}:${pad(minute)}`;

/**
 * Reads Google's display dates ("Sat, Dec 7, 8 – 11 PM") into UTC instants. Google omits the
 * year, so the date is taken as the next occurrence on or after yesterday.
 */
export function parseGoogleWhen(
  startDate: string | undefined,
  when: string | undefined,
  now: Date,
  timeZone: string,
): { start: string; end?: string; allDay: boolean } | null {
  const md = monthDay(startDate ?? '') ?? monthDay(when ?? '');
  if (!md) return null;
  const yesterday = new Date(now.getTime() - 86_400_000);
  let year = yesterday.getUTCFullYear();
  if (
    Date.UTC(year, md.month, md.day) <
    Date.UTC(year, yesterday.getUTCMonth(), yesterday.getUTCDate())
  )
    year++;
  const localDate = `${year}-${pad(md.month + 1)}-${pad(md.day)}`;

  const times = clockTimes(when ?? '');
  // "Dec 7 – 9" is a date range: a bare number with no minutes or AM/PM is not a time.
  if (!times.some((t) => t.explicit)) return { start: `${localDate}T00:00:00.000Z`, allDay: true };

  // "8 – 11 PM" shares the second time's meridiem; a bare hour is most likely evening.
  const first = times[0];
  const firstMeridiem = first.meridiem ?? times[1]?.meridiem ?? 'pm';
  const start = zonedToUtc(`${localDate}T${to24(first, firstMeridiem)}`, timeZone);
  let end: Date | undefined;
  if (times[1]) {
    end = zonedToUtc(
      `${localDate}T${to24(times[1], times[1].meridiem ?? firstMeridiem)}`,
      timeZone,
    );
    if (end <= start) end = new Date(end.getTime() + 86_400_000);
  }
  return { start: start.toISOString(), end: end?.toISOString(), allDay: false };
}

export function normalizeSerp(raw: SerpEvent, now: Date, timeZone: string): NormalizedEvent | null {
  const when = parseGoogleWhen(raw.date?.start_date, raw.date?.when, now, timeZone);
  if (!when) return null;
  const address = raw.address?.join(', ');
  const venueName = raw.venue?.name ?? raw.address?.[0]?.split(',')[0]?.trim();
  const url = safeUrl(raw.link) ?? safeUrl(raw.ticket_info?.find((t) => t.link)?.link);
  return {
    ref: {
      source: 'serpapi',
      externalId: stableHash(raw.title, raw.date?.start_date, venueName),
      ...(url ? { url } : {}),
    },
    title: raw.title.trim(),
    description: plainText(raw.description),
    ...when,
    venue: venueName ? { name: venueName, address } : undefined,
    category: categorize(raw.title, raw.description),
    genres: [],
    performers: [],
    imageUrl: safeUrl(raw.image) ?? safeUrl(raw.thumbnail),
    url,
  };
}

export interface SerpOptions {
  /** Searches to run; each costs at least one call. */
  queries: string[];
  /** Calls this run may spend; the caller enforces the monthly cap. */
  maxCalls: number;
  /** Called after each successful (billed) search. SerpApi does not bill failed ones. */
  onCall?: () => Promise<void>;
  pagesPerQuery?: number;
  now?: () => Date;
}

export function serpapi(
  apiKey: string,
  fetchImpl: FetchLike = fetch,
  options: SerpOptions,
): DiscoverySource {
  return {
    id: 'serpapi',
    async discover(q: AreaQuery): Promise<SourceResult> {
      const now = options.now?.() ?? new Date();
      const events: NormalizedEvent[] = [];
      let calls = 0;
      for (const query of options.queries) {
        for (let pageIndex = 0; pageIndex < (options.pagesPerQuery ?? 2); pageIndex++) {
          if (calls >= options.maxCalls) return { events, calls };
          const params = new URLSearchParams({
            engine: 'google_events',
            q: query,
            hl: 'en',
            htichips: 'date:month',
            start: String(pageIndex * 10),
          });
          const url = `${BASE}?${params}&api_key=${encodeURIComponent(apiKey)}`;
          const data = await getJson(fetchImpl, 'serpapi', url, page, { timeoutMs: 20_000 });
          calls++;
          // Recorded per call, so a run cut short (timeout, function limit) still counts.
          await options.onCall?.();
          const results = data.events_results ?? [];
          for (const raw of results) {
            const normalized = normalizeSerp(raw, now, q.timezone);
            if (normalized) events.push(normalized);
          }
          if (results.length < 10) break;
        }
      }
      return { events, calls };
    },
  };
}
