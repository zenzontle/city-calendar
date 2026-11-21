import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  defaultPreferences,
  preferencesSchema,
  storedEventSchema,
  venueSchema,
  type Preferences,
  type SourceId,
  type StoredEvent,
  type Venue,
} from '@/lib/events/model';
import { LOOKBACK_MS, type Store, type Usage } from './types';

const BATCH = 500;
const PAGE = 1000;

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`Supabase ${what} failed: ${result.error.message}`);
  return result.data;
}

const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

/** Supabase-backed store. Server-only: it uses the secret key, which bypasses RLS. */
export class SupabaseStore implements Store {
  private readonly db: SupabaseClient;

  constructor(url: string, secretKey: string) {
    this.db = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            signal: AbortSignal.any([
              AbortSignal.timeout(10_000),
              ...(init?.signal ? [init.signal] : []),
            ]),
          }),
      },
    });
  }

  /** Reads every row of a query, a page at a time. */
  private async all<T>(
    query: (
      from: number,
      to: number,
    ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
    what: string,
  ): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = check(await query(from, from + PAGE - 1), what) ?? [];
      rows.push(...page);
      if (page.length < PAGE) return rows;
    }
  }

  async getPreferences(): Promise<Preferences> {
    const data = check(
      await this.db.from('preferences').select('data').eq('id', 1).maybeSingle(),
      'read preferences',
    );
    return data ? preferencesSchema.parse(data.data) : defaultPreferences();
  }
  async savePreferences(prefs: Preferences) {
    check(
      await this.db
        .from('preferences')
        .upsert({ id: 1, data: prefs, updated_at: new Date().toISOString() }),
      'save preferences',
    );
  }

  async listVenues(): Promise<Venue[]> {
    const rows = await this.all<{ data: unknown }>(
      (from, to) => this.db.from('venues').select('data').order('id').range(from, to),
      'list venues',
    );
    return rows.map((r) => venueSchema.parse(r.data));
  }
  async getVenue(id: string) {
    const row = check(
      await this.db.from('venues').select('data').eq('id', id).maybeSingle(),
      'read venue',
    );
    return row ? venueSchema.parse(row.data) : undefined;
  }
  async saveVenues(venues: Venue[]) {
    const now = new Date().toISOString();
    for (const batch of chunks(venues, BATCH)) {
      check(
        await this.db
          .from('venues')
          .upsert(batch.map((v) => ({ id: v.id, followed: v.followed, data: v, updated_at: now }))),
        'save venues',
      );
    }
  }
  async deleteVenue(id: string) {
    // The FK only nulls the venue_id column; the event JSON must forget the venue too.
    const rows = await this.all<{ data: unknown }>(
      (from, to) =>
        this.db.from('events').select('data').eq('venue_id', id).order('id').range(from, to),
      'find venue events',
    );
    const events = rows.map((r) => {
      const event = storedEventSchema.parse(r.data);
      delete event.venueId;
      return event;
    });
    await this.saveEvents(events);
    check(await this.db.from('venues').delete().eq('id', id), 'delete venue');
  }

  async listEvents({ from, to }: { from: Date; to: Date }) {
    const rows = await this.all<{ data: unknown }>(
      (lo, hi) =>
        this.db
          .from('events')
          .select('data')
          .lte('start_at', to.toISOString())
          .or(
            `end_at.gte."${new Date(from.getTime() - LOOKBACK_MS).toISOString()}",and(end_at.is.null,start_at.gte."${new Date(from.getTime() - LOOKBACK_MS).toISOString()}")`,
          )
          .order('start_at')
          .order('id')
          .range(lo, hi),
      'list events',
    );
    return rows.map((r) => storedEventSchema.parse(r.data));
  }
  async getEvent(id: string) {
    const row = check(
      await this.db.from('events').select('data').eq('id', id).maybeSingle(),
      'read event',
    );
    return row ? storedEventSchema.parse(row.data) : undefined;
  }
  async listStarredEvents() {
    const rows = await this.all<{ events: { data: unknown } | { data: unknown }[] | null }>(
      (from, to) =>
        this.db.from('starred').select('events(data)').order('event_id').range(from, to),
      'list starred events',
    );
    return rows
      .flatMap((r) => (Array.isArray(r.events) ? r.events : r.events ? [r.events] : []))
      .map((e) => storedEventSchema.parse(e.data));
  }
  async saveEvents(events: StoredEvent[]) {
    for (const batch of chunks(events, BATCH)) {
      check(
        await this.db.from('events').upsert(
          batch.map((e) => ({
            id: e.id,
            start_at: e.start,
            end_at: e.end ?? null,
            venue_id: e.venueId ?? null,
            data: e,
            updated_at: e.updatedAt,
          })),
        ),
        'save events',
      );
    }
  }
  async pruneEvents(before: Date) {
    const starred = await this.listStarred();
    const cutoff = before.toISOString();
    const stale = await this.all<{ id: string; start_at: string; end_at: string | null }>(
      (from, to) =>
        this.db
          .from('events')
          .select('id, start_at, end_at')
          .lt('start_at', cutoff)
          .order('id')
          .range(from, to),
      'find past events',
    );
    const ids = stale
      .filter((e) => !starred.has(e.id) && (e.end_at ?? e.start_at) < cutoff)
      .map((e) => e.id);
    for (const batch of chunks(ids, 200)) {
      check(await this.db.from('events').delete().in('id', batch), 'prune events');
    }
    return ids.length;
  }

  async listStarred() {
    const rows = await this.all<{ event_id: string }>(
      (from, to) => this.db.from('starred').select('event_id').order('event_id').range(from, to),
      'list starred',
    );
    return new Set(rows.map((r) => r.event_id));
  }
  async setStarred(eventId: string, starred: boolean) {
    check(
      starred
        ? await this.db.from('starred').upsert({ event_id: eventId })
        : await this.db.from('starred').delete().eq('event_id', eventId),
      'update star',
    );
  }
  async listFeedback() {
    const rows = await this.all<{ event_id: string; value: number }>(
      (from, to) =>
        this.db.from('feedback').select('event_id, value').order('event_id').range(from, to),
      'list feedback',
    );
    return new Map(rows.map((r) => [r.event_id, r.value]));
  }
  async setFeedback(eventId: string, value: -1 | 0 | 1) {
    check(
      value === 0
        ? await this.db.from('feedback').delete().eq('event_id', eventId)
        : await this.db.from('feedback').upsert({ event_id: eventId, value }),
      'update feedback',
    );
  }

  async getUsage(source: SourceId, month: string): Promise<Usage> {
    const row = check(
      await this.db
        .from('api_usage')
        .select('calls, last_run_at')
        .eq('source', source)
        .eq('month', month)
        .maybeSingle(),
      'read usage',
    );
    return row ? { calls: row.calls, lastRunAt: row.last_run_at ?? undefined } : { calls: 0 };
  }
  async recordUsage(source: SourceId, month: string, calls: number, ranAt: string) {
    check(
      await this.db.rpc('record_api_usage', {
        p_source: source,
        p_month: month,
        p_calls: calls,
        p_ran_at: ranAt,
      }),
      'record usage',
    );
  }
}
