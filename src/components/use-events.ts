'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { Category } from '@/lib/events/model';
import type { EventsResponse } from '@/lib/queries';
import type { ScoredEvent } from '@/lib/relevance';

export interface EventFilters {
  days: number;
  categories: Category[];
  maxPrice: string;
  q: string;
  sort: 'relevance' | 'date';
  all: boolean;
  starred?: boolean;
}

export function filterParams(f: EventFilters): string {
  const params = new URLSearchParams({ days: String(f.days), sort: f.sort });
  if (f.categories.length) params.set('categories', f.categories.join(','));
  if (f.maxPrice.trim()) params.set('maxPrice', f.maxPrice.trim());
  if (f.q.trim()) params.set('q', f.q.trim());
  if (f.all) params.set('all', '1');
  if (f.starred) params.set('starred', '1');
  return params.toString();
}

/** Loads events for the filters and offers star/feedback updates that refresh the list. */
export function useEvents(filters: EventFilters) {
  const [data, setData] = useState<EventsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const query = filterParams(filters);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<EventsResponse>(`/api/events?${query}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const star = useCallback(
    async (event: ScoredEvent, starred: boolean) => {
      setData(
        (d) =>
          d && { ...d, events: d.events.map((e) => (e.id === event.id ? { ...e, starred } : e)) },
      );
      try {
        await api(`/api/events/${encodeURIComponent(event.id)}/star`, {
          method: 'POST',
          json: { starred },
        });
      } catch (e) {
        setError((e as Error).message);
        void load();
      }
    },
    [load],
  );

  const feedback = useCallback(
    async (event: ScoredEvent, value: -1 | 0 | 1) => {
      try {
        await api(`/api/events/${encodeURIComponent(event.id)}/feedback`, {
          method: 'POST',
          json: { value },
        });
        await load();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [load],
  );

  return { data, error, loading, reload: load, star, feedback };
}
