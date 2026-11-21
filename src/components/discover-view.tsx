'use client';

import dynamic from 'next/dynamic';
import { useCallback, useState } from 'react';
import type { Preferences } from '@/lib/events/model';
import type { ScoredEvent } from '@/lib/relevance';
import { EventCard } from './event-card';
import { FilterBar } from './filter-bar';
import { RefreshButton } from './refresh-button';
import { useEvents, type EventFilters } from './use-events';

const EventMap = dynamic(() => import('./event-map'), {
  ssr: false,
  loading: () => <div className="map" aria-busy="true" />,
});

export function DiscoverView({ prefs }: { prefs: Preferences }) {
  const [filters, setFilters] = useState<EventFilters>({
    days: Math.min(prefs.daysAhead, 30),
    categories: [],
    maxPrice: prefs.maxPrice != null ? String(prefs.maxPrice) : '',
    q: '',
    sort: 'relevance',
    all: false,
  });
  const [view, setView] = useState<'list' | 'map'>('list');
  const [selectedId, setSelectedId] = useState<string>();
  const { data, error, loading, reload, star, feedback } = useEvents(filters);
  const events = data?.events ?? [];

  const selectOnMap = useCallback((event: ScoredEvent) => {
    setSelectedId(event.id);
    setView('map');
  }, []);
  const selectInList = useCallback((id: string) => {
    setSelectedId(id);
    document
      .getElementById(`event-${id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Things to do near {prefs.home?.label}</h1>
          <p className="muted small" aria-live="polite">
            {loading
              ? 'Loading…'
              : `${events.length} event${events.length === 1 ? '' : 's'} within ${prefs.radiusKm} km`}
          </p>
        </div>
        <RefreshButton onDone={reload} />
      </div>
      <FilterBar filters={filters} onChange={setFilters} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="view-toggle row" role="group" aria-label="View">
        <button
          type="button"
          className="chip"
          aria-pressed={view === 'list'}
          onClick={() => setView('list')}
        >
          List
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={view === 'map'}
          onClick={() => setView('map')}
        >
          Map
        </button>
      </div>
      <div className="discover" data-view={view}>
        {events.length === 0 && !loading ? (
          <div className="event-list empty">
            Nothing here yet. Press <strong>Refresh now</strong>, widen the filters, or follow some
            venues.
          </div>
        ) : (
          <ul className="event-list" aria-label="Events">
            {events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                homeZone={prefs.timezone}
                selected={event.id === selectedId}
                onStar={star}
                onFeedback={feedback}
                onSelect={selectOnMap}
              />
            ))}
          </ul>
        )}
        <div className="map-pane">
          <EventMap
            events={events}
            home={prefs.home}
            homeZone={prefs.timezone}
            selectedId={selectedId}
            onSelect={selectInList}
          />
        </div>
      </div>
    </>
  );
}
