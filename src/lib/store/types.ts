import type { Preferences, SourceId, StoredEvent, Venue } from '@/lib/events/model';

export interface Usage {
  calls: number;
  lastRunAt?: string;
}

/** Persistence for the single user's data. Implemented by Supabase and by a local JSON file. */
export interface Store {
  getPreferences(): Promise<Preferences>;
  savePreferences(prefs: Preferences): Promise<void>;

  listVenues(): Promise<Venue[]>;
  getVenue(id: string): Promise<Venue | undefined>;
  saveVenues(venues: Venue[]): Promise<void>;
  deleteVenue(id: string): Promise<void>;

  /**
   * Events overlapping [from - 7 days, to]: starting by `to`, and ending (or, without an end,
   * starting) on or after `from - 7 days`. Long exhibitions that began months ago are included.
   */
  listEvents(range: { from: Date; to: Date }): Promise<StoredEvent[]>;
  getEvent(id: string): Promise<StoredEvent | undefined>;
  /** Every starred event, past or future, for the calendar feed and the Saved page. */
  listStarredEvents(): Promise<StoredEvent[]>;
  saveEvents(events: StoredEvent[]): Promise<void>;
  /** Deletes events that ended before `before`, except starred ones. Returns how many. */
  pruneEvents(before: Date): Promise<number>;

  listStarred(): Promise<Set<string>>;
  setStarred(eventId: string, starred: boolean): Promise<void>;
  listFeedback(): Promise<Map<string, number>>;
  /** 1 = 👍, -1 = 👎, 0 clears. */
  setFeedback(eventId: string, value: -1 | 0 | 1): Promise<void>;

  getUsage(source: SourceId, month: string): Promise<Usage>;
  recordUsage(source: SourceId, month: string, calls: number, ranAt: string): Promise<void>;
}

export const LOOKBACK_MS = 7 * 86_400_000;

export const monthKey = (date: Date) => date.toISOString().slice(0, 7);
