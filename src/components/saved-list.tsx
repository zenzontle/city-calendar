'use client';

import type { Preferences } from '@/lib/events/model';
import { EventCard } from './event-card';
import { useEvents } from './use-events';

/** Upcoming starred events; past ones stay in the calendar feed but leave this list. */
export function SavedList({ prefs }: { prefs: Preferences }) {
  const { data, error, loading, star, feedback } = useEvents({
    days: 365,
    categories: [],
    maxPrice: '',
    q: '',
    sort: 'date',
    all: true,
    starred: true,
  });
  const events = data?.events.filter((e) => e.starred) ?? [];
  if (error) return <p className="error">{error}</p>;
  if (!loading && events.length === 0) {
    return <p className="empty">No saved events yet. Press ☆ Save on anything in Discover.</p>;
  }
  return (
    <ul className="event-list" aria-label="Saved events">
      {events.map((event) => (
        <EventCard
          key={event.id}
          event={event}
          homeZone={prefs.timezone}
          onStar={star}
          onFeedback={feedback}
        />
      ))}
    </ul>
  );
}
