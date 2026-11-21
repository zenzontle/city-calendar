'use client';

import { useCallback, useState } from 'react';
import { api } from '@/lib/client';
import type { Venue, VenueSource } from '@/lib/events/model';
import type { VenueSearchResult } from '@/lib/sources/types';
import type { Detection } from '@/lib/venues/detect';

const SOURCE_NAMES: Record<VenueSource['type'], string> = {
  ticketmaster: 'Ticketmaster',
  seatgeek: 'SeatGeek',
  ical: 'Calendar feed',
  jsonld: 'Website events',
  eventbrite: 'Eventbrite',
};

const describe = (s: VenueSource) =>
  s.type === 'ical' || s.type === 'jsonld'
    ? `${SOURCE_NAMES[s.type]} (${new URL(s.url).host})`
    : SOURCE_NAMES[s.type];

type SearchResult = VenueSearchResult & { distanceKm?: number };

export function VenuesView({
  searchable,
  initialVenues,
}: {
  searchable: boolean;
  initialVenues: Venue[];
}) {
  const [venues, setVenues] = useState<Venue[]>(initialVenues);
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [url, setUrl] = useState('');
  const [detected, setDetected] = useState<(Detection & { url: string }) | null>(null);
  const [name, setName] = useState('');

  const load = useCallback(async () => {
    try {
      setVenues((await api<{ venues: Venue[] }>('/api/venues')).venues);
    } catch (e) {
      setStatus((e as Error).message);
    }
  }, []);

  async function follow(input: Partial<Venue> & { name: string; sources: VenueSource[] }) {
    try {
      await api('/api/venues', { method: 'POST', json: input });
      setStatus(`Following ${input.name}. Press Refresh now on Discover to pull its events.`);
      await load();
    } catch (e) {
      setStatus((e as Error).message);
    }
  }

  async function setFollowed(venue: Venue, followed: boolean) {
    await api(`/api/venues/${encodeURIComponent(venue.id)}`, {
      method: 'PATCH',
      json: { followed },
    }).catch((e) => setStatus((e as Error).message));
    await load();
  }

  async function remove(venue: Venue) {
    if (!confirm(`Remove ${venue.name}? Its past events stay, but it will no longer be tracked.`))
      return;
    await api(`/api/venues/${encodeURIComponent(venue.id)}`, { method: 'DELETE' }).catch((e) =>
      setStatus((e as Error).message),
    );
    await load();
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setStatus('Searching…');
    try {
      const data = await api<{ venues: SearchResult[]; errors: string[] }>(
        `/api/venues/search?q=${encodeURIComponent(query)}`,
      );
      setResults(data.venues);
      setStatus(
        data.errors.length ? data.errors.join('; ') : data.venues.length ? '' : 'No venues found.',
      );
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  async function detect(e: React.FormEvent) {
    e.preventDefault();
    setStatus('Looking at the website…');
    setDetected(null);
    try {
      const result = await api<Detection>('/api/venues/detect', { method: 'POST', json: { url } });
      setDetected({ ...result, url });
      setName(result.name ?? '');
      setStatus(
        result.sources.length ? '' : 'No calendar feed or event listings found on that site.',
      );
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  const followed = venues.filter((v) => v.followed);
  const others = venues.filter((v) => !v.followed);

  return (
    <>
      <p className="status small" role="status">
        {status}
      </p>

      <section className="panel" aria-labelledby="followed-heading">
        <h2 id="followed-heading" style={{ marginTop: 0 }}>
          Venues you follow
        </h2>
        {followed.length === 0 ? (
          <p className="muted small">
            None yet. Follow venues to always see their events, even outside your radius.
          </p>
        ) : (
          <ul className="list">
            {followed.map((v) => (
              <li key={v.id}>
                <div>
                  <strong>{v.name}</strong>
                  <div className="small muted">
                    {v.sources.length
                      ? v.sources.map(describe).join(' · ')
                      : 'Events matched by venue name only'}
                  </div>
                </div>
                <div className="row">
                  <button type="button" onClick={() => setFollowed(v, false)}>
                    Unfollow
                  </button>
                  <button type="button" className="ghost" onClick={() => remove(v)}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="url-heading">
        <h2 id="url-heading" style={{ marginTop: 0 }}>
          Add a venue by website
        </h2>
        <p className="small muted">
          Paste the venue’s site or events page. The app looks for a calendar feed (iCal), event
          listings in the page, or an Eventbrite organizer page.
        </p>
        <form className="row" onSubmit={detect}>
          <label style={{ flex: 1 }}>
            <span className="visually-hidden">Venue website</span>
            <input
              type="url"
              required
              placeholder="https://venue.example/events"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <button type="submit">Check site</button>
        </form>
        {detected && detected.sources.length > 0 && (
          <div style={{ marginTop: '0.75rem' }}>
            <p className="small">Found: {detected.sources.map(describe).join(', ')}</p>
            <div className="row">
              <label>
                Venue name
                <input value={name} onChange={(e) => setName(e.target.value)} required />
              </label>
              <button
                type="button"
                className="primary"
                disabled={!name.trim()}
                onClick={() =>
                  follow({
                    name: name.trim(),
                    address: detected.address,
                    lat: detected.lat,
                    lon: detected.lon,
                    website: detected.url,
                    sources: detected.sources,
                  })
                }
              >
                Follow
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="search-heading">
        <h2 id="search-heading" style={{ marginTop: 0 }}>
          Search ticketed venues
        </h2>
        {searchable ? (
          <>
            <form className="row" onSubmit={search}>
              <label style={{ flex: 1 }}>
                <span className="visually-hidden">Venue to search for</span>
                <input
                  type="search"
                  required
                  placeholder="Venue name"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button type="submit">Search</button>
            </form>
            {results.length > 0 && (
              <ul className="list" style={{ marginTop: '0.75rem' }}>
                {results.map((r) => (
                  <li key={JSON.stringify(r.source)}>
                    <div>
                      <strong>{r.name}</strong>
                      <div className="small muted">
                        {[
                          r.address,
                          r.distanceKm !== undefined && `${r.distanceKm.toFixed(1)} km`,
                          SOURCE_NAMES[r.source.type],
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <button type="button" onClick={() => follow({ ...r, sources: [r.source] })}>
                      Follow
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="small muted">Add a Ticketmaster or SeatGeek key to search their venues.</p>
        )}
      </section>

      {others.length > 0 && (
        <section className="panel" aria-labelledby="seen-heading">
          <h2 id="seen-heading" style={{ marginTop: 0 }}>
            Venues seen in your events
          </h2>
          <ul className="list">
            {others.slice(0, 50).map((v) => (
              <li key={v.id}>
                <span>
                  {v.name}
                  {v.address && <span className="small muted"> · {v.address}</span>}
                </span>
                <button type="button" onClick={() => setFollowed(v, true)}>
                  Follow
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
