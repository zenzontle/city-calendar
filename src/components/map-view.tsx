'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { Preferences } from '@/lib/events/model';
import { FilterBar } from './filter-bar';
import { useEvents, type EventFilters } from './use-events';

const EventMap = dynamic(() => import('./event-map'), {
  ssr: false,
  loading: () => <div className="map full-map" aria-busy="true" />,
});

export function MapView({ prefs }: { prefs: Preferences }) {
  const [filters, setFilters] = useState<EventFilters>({
    days: 7,
    categories: [],
    maxPrice: prefs.maxPrice != null ? String(prefs.maxPrice) : '',
    q: '',
    sort: 'date',
    all: false,
  });
  const { data, error } = useEvents(filters);
  const events = data?.events ?? [];
  const unplaced = events.filter((e) => e.lat === undefined).length;
  return (
    <>
      <div className="page-head">
        <h1>Map</h1>
        <p className="muted small" aria-live="polite">
          {events.length - unplaced} on the map{unplaced ? `, ${unplaced} without a location` : ''}
        </p>
      </div>
      <FilterBar filters={filters} onChange={setFilters} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <EventMap events={events} home={prefs.home} homeZone={prefs.timezone} className="full-map" />
    </>
  );
}
