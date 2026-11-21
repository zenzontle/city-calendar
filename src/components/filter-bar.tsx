'use client';

import { CATEGORIES } from '@/lib/events/model';
import { CATEGORY_LABELS } from '@/lib/format';
import type { EventFilters } from './use-events';

const RANGES = [
  { days: 3, label: 'Next 3 days' },
  { days: 7, label: 'This week' },
  { days: 30, label: 'Next 30 days' },
  { days: 90, label: 'Next 90 days' },
];

interface Props {
  filters: EventFilters;
  onChange: (next: EventFilters) => void;
}

export function FilterBar({ filters, onChange }: Props) {
  const set = <K extends keyof EventFilters>(key: K, value: EventFilters[K]) =>
    onChange({ ...filters, [key]: value });
  return (
    <div className="filters" role="search">
      <div className="row">
        <label>
          <span className="visually-hidden">Search</span>
          <input
            type="search"
            placeholder="Search title, artist, venue"
            value={filters.q}
            onChange={(e) => set('q', e.target.value)}
          />
        </label>
        <label>
          When
          <select value={filters.days} onChange={(e) => set('days', Number(e.target.value))}>
            {RANGES.map((r) => (
              <option key={r.days} value={r.days}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Max price
          <input
            type="number"
            min={0}
            inputMode="numeric"
            placeholder="Any"
            style={{ width: '6rem' }}
            value={filters.maxPrice}
            onChange={(e) => set('maxPrice', e.target.value)}
          />
        </label>
        <label>
          Sort
          <select
            value={filters.sort}
            onChange={(e) => set('sort', e.target.value as EventFilters['sort'])}
          >
            <option value="relevance">Best match</option>
            <option value="date">Date</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={filters.all}
            onChange={(e) => set('all', e.target.checked)}
          />
          Show everything
        </label>
      </div>
      <div className="chips" role="group" aria-label="Categories">
        {CATEGORIES.map((c) => {
          const on = filters.categories.includes(c);
          return (
            <button
              key={c}
              type="button"
              className="chip"
              aria-pressed={on}
              onClick={() =>
                set(
                  'categories',
                  on ? filters.categories.filter((x) => x !== c) : [...filters.categories, c],
                )
              }
            >
              {CATEGORY_LABELS[c]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
