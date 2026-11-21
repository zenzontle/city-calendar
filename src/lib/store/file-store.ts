import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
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

const fileSchema = z.object({
  preferences: preferencesSchema.optional(),
  venues: z.array(venueSchema).default([]),
  events: z.array(storedEventSchema).default([]),
  starred: z.array(z.string()).default([]),
  feedback: z.record(z.string(), z.union([z.literal(1), z.literal(-1)])).default({}),
  usage: z
    .record(z.string(), z.object({ calls: z.number(), lastRunAt: z.string().optional() }))
    .default({}),
});
type Data = z.infer<typeof fileSchema>;

const empty = (): Data => fileSchema.parse({});

/**
 * Keeps everything in one JSON file. For local use and tests only: it is not safe across
 * processes, and serverless hosts have no writable disk.
 */
export class FileStore implements Store {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly path: string) {}

  private async read(): Promise<Data> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty();
      throw error;
    }
    return fileSchema.parse(JSON.parse(text));
  }

  /** Serializes read-modify-write cycles within this process. */
  private mutate<T>(change: (data: Data) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const data = await this.read();
      const result = change(data);
      await mkdir(dirname(this.path), { recursive: true });
      const temp = `${this.path}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(data));
      await rename(temp, this.path);
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async view<T>(pick: (data: Data) => T): Promise<T> {
    await this.queue;
    return pick(await this.read());
  }

  getPreferences(): Promise<Preferences> {
    return this.view((d) => d.preferences ?? defaultPreferences());
  }
  async savePreferences(prefs: Preferences) {
    await this.mutate((d) => void (d.preferences = prefs));
  }

  listVenues(): Promise<Venue[]> {
    return this.view((d) => d.venues);
  }
  getVenue(id: string) {
    return this.view((d) => d.venues.find((v) => v.id === id));
  }
  async saveVenues(venues: Venue[]) {
    await this.mutate((d) => {
      const byId = new Map(d.venues.map((v) => [v.id, v]));
      for (const venue of venues) byId.set(venue.id, venue);
      d.venues = [...byId.values()];
    });
  }
  async deleteVenue(id: string) {
    await this.mutate((d) => {
      d.venues = d.venues.filter((v) => v.id !== id);
      for (const event of d.events) if (event.venueId === id) delete event.venueId;
    });
  }

  listEvents({ from, to }: { from: Date; to: Date }) {
    const lo = from.getTime() - LOOKBACK_MS;
    const hi = to.getTime();
    return this.view((d) =>
      d.events.filter((e) => Date.parse(e.start) <= hi && Date.parse(e.end ?? e.start) >= lo),
    );
  }
  getEvent(id: string) {
    return this.view((d) => d.events.find((e) => e.id === id));
  }
  listStarredEvents() {
    return this.view((d) => {
      const starred = new Set(d.starred);
      return d.events.filter((e) => starred.has(e.id));
    });
  }
  async saveEvents(events: StoredEvent[]) {
    await this.mutate((d) => {
      const byId = new Map(d.events.map((e) => [e.id, e]));
      for (const event of events) byId.set(event.id, event);
      d.events = [...byId.values()];
    });
  }
  pruneEvents(before: Date) {
    const cutoff = before.getTime();
    return this.mutate((d) => {
      const starred = new Set(d.starred);
      const kept = d.events.filter(
        (e) => starred.has(e.id) || Date.parse(e.end ?? e.start) >= cutoff,
      );
      const removed = d.events.length - kept.length;
      const keptIds = new Set(kept.map((e) => e.id));
      d.events = kept;
      for (const id of Object.keys(d.feedback)) if (!keptIds.has(id)) delete d.feedback[id];
      return removed;
    });
  }

  listStarred() {
    return this.view((d) => new Set(d.starred));
  }
  async setStarred(eventId: string, starred: boolean) {
    await this.mutate((d) => {
      const set = new Set(d.starred);
      if (starred) set.add(eventId);
      else set.delete(eventId);
      d.starred = [...set];
    });
  }
  listFeedback() {
    return this.view((d) => new Map(Object.entries(d.feedback)));
  }
  async setFeedback(eventId: string, value: -1 | 0 | 1) {
    await this.mutate((d) => {
      if (value === 0) delete d.feedback[eventId];
      else d.feedback[eventId] = value;
    });
  }

  getUsage(source: SourceId, month: string): Promise<Usage> {
    return this.view((d) => d.usage[`${source}:${month}`] ?? { calls: 0 });
  }
  async recordUsage(source: SourceId, month: string, calls: number, ranAt: string) {
    await this.mutate((d) => {
      const key = `${source}:${month}`;
      d.usage[key] = { calls: (d.usage[key]?.calls ?? 0) + calls, lastRunAt: ranAt };
    });
  }
}
