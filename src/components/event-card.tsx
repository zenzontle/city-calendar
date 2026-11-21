'use client';

import { CATEGORY_LABELS, formatPrice, formatWhen, SOURCE_LABELS } from '@/lib/format';
import type { ScoredEvent } from '@/lib/relevance';

interface Props {
  event: ScoredEvent;
  homeZone: string;
  selected?: boolean;
  onStar: (event: ScoredEvent, starred: boolean) => void;
  onFeedback: (event: ScoredEvent, value: -1 | 0 | 1) => void;
  onSelect?: (event: ScoredEvent) => void;
}

export function EventCard({ event, homeZone, selected, onStar, onFeedback, onSelect }: Props) {
  const price = formatPrice(event.priceMin, event.priceMax, event.currency);
  const sources = [...new Set(event.sources.map((s) => SOURCE_LABELS[s.source] ?? s.source))];
  return (
    <li
      className="event-card"
      data-cat={event.category}
      data-selected={selected}
      id={`event-${event.id}`}
    >
      {event.imageUrl ? (
        // Event images come from arbitrary hosts, so Next's optimizer is not used.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={event.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <div className="placeholder" aria-hidden="true" />
      )}
      <div>
        <h3>
          {event.url ? (
            <a href={event.url} target="_blank" rel="noopener noreferrer">
              {event.title}
            </a>
          ) : (
            event.title
          )}
        </h3>
        <p className="event-meta">{formatWhen(event, homeZone)}</p>
        <p className="event-meta">
          {event.venueName ?? 'Venue not listed'}
          {event.distanceKm !== undefined && ` · ${event.distanceKm.toFixed(1)} km`}
          {price && ` · ${price}`}
        </p>
        <div className="row small">
          <span className="badge">{CATEGORY_LABELS[event.category]}</span>
          <span className="muted">{sources.join(', ')}</span>
        </div>
        {event.reasons.length > 0 && <p className="reasons">{event.reasons.join(' · ')}</p>}
        <div className="event-actions">
          <button
            type="button"
            className="star"
            aria-pressed={event.starred}
            onClick={() => onStar(event, !event.starred)}
          >
            {event.starred ? '★ Saved' : '☆ Save'}
          </button>
          <button
            type="button"
            className="up"
            aria-pressed={event.feedback === 1}
            aria-label="More like this"
            title="More like this"
            onClick={() => onFeedback(event, event.feedback === 1 ? 0 : 1)}
          >
            👍
          </button>
          <button
            type="button"
            className="down"
            aria-pressed={event.feedback === -1}
            aria-label="Not interested"
            title="Not interested (hides it)"
            onClick={() => onFeedback(event, event.feedback === -1 ? 0 : -1)}
          >
            👎
          </button>
          {onSelect && event.lat !== undefined && (
            <button type="button" className="ghost" onClick={() => onSelect(event)}>
              Show on map
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
