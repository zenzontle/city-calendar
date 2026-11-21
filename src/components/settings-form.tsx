'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { CATEGORIES, type Preferences } from '@/lib/events/model';
import { CATEGORY_LABELS } from '@/lib/format';
import { shortLabel, type Place } from '@/lib/geocode';
import { TermInput } from './term-input';

interface Props {
  initial: Preferences;
  configured: Record<string, boolean>;
}

const SOURCE_HELP: [string, string, string][] = [
  ['ticketmaster', 'Ticketmaster', 'TICKETMASTER_API_KEY'],
  ['seatgeek', 'SeatGeek', 'SEATGEEK_CLIENT_ID'],
  ['serpapi', 'Google Events (SerpApi, about weekly)', 'SERPAPI_API_KEY'],
  ['eventbrite', 'Eventbrite (followed organizers)', 'EVENTBRITE_TOKEN'],
];

export function SettingsForm({ initial, configured }: Props) {
  const router = useRouter();
  const [prefs, setPrefs] = useState(initial);
  const [placeQuery, setPlaceQuery] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  // Choosing a home on first setup also adopts the device's time zone (instead of the UTC
  // default), since sources that give times without an offset are read in it.
  const setHome = (home: NonNullable<Preferences['home']>) =>
    setPrefs((p) => ({
      ...p,
      home,
      timezone:
        p.timezone === 'UTC' ? Intl.DateTimeFormat().resolvedOptions().timeZone : p.timezone,
    }));
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) =>
    setPrefs((p) => ({ ...p, [key]: value }));

  async function search(e?: { preventDefault(): void }) {
    e?.preventDefault();
    if (!placeQuery.trim()) return;
    setStatus('Searching…');
    try {
      const { places } = await api<{ places: Place[] }>(
        `/api/geocode?q=${encodeURIComponent(placeQuery)}`,
      );
      setPlaces(places);
      setStatus(places.length ? '' : 'No matches. Try adding the state or country.');
    } catch (error) {
      setStatus((error as Error).message);
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) return setStatus('This browser cannot share its location.');
    setStatus('Locating…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHome({ lat: pos.coords.latitude, lon: pos.coords.longitude, label: 'My location' });
        setStatus('Location set. Save to keep it.');
      },
      () => setStatus('Location permission was denied.'),
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { learned: _learned, ...editable } = prefs;
      void _learned;
      await api('/api/preferences', { method: 'PUT', json: editable });
      setStatus('Saved.');
      router.refresh();
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <fieldset>
        <legend>Home location</legend>
        <p className="small" data-testid="home-label">
          {prefs.home ? (
            <>
              Current: <strong>{prefs.home.label}</strong> ({prefs.home.lat.toFixed(3)},{' '}
              {prefs.home.lon.toFixed(3)})
            </>
          ) : (
            'Not set yet.'
          )}
        </p>
        <div className="row">
          <label style={{ flex: 1 }}>
            <span className="visually-hidden">City or address</span>
            <input
              type="search"
              placeholder="City or address, e.g. Austin, TX"
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && search(e)}
            />
          </label>
          <button type="button" onClick={() => search()}>
            Find
          </button>
          <button type="button" className="ghost" onClick={useMyLocation}>
            Use my location
          </button>
        </div>
        {places.length > 0 && (
          <ul className="list">
            {places.map((p) => (
              <li key={`${p.lat},${p.lon}`}>
                <span className="small">{p.label}</span>
                <button
                  type="button"
                  onClick={() => {
                    setHome({ lat: p.lat, lon: p.lon, label: shortLabel(p.label) });
                    setPlaces([]);
                    setStatus('Location set. Save to keep it.');
                  }}
                >
                  Use this
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="row">
          <label>
            Radius (km)
            <input
              type="number"
              min={1}
              max={300}
              value={prefs.radiusKm}
              onChange={(e) => set('radiusKm', Number(e.target.value))}
            />
          </label>
          <label>
            Look ahead (days)
            <input
              type="number"
              min={1}
              max={365}
              value={prefs.daysAhead}
              onChange={(e) => set('daysAhead', Number(e.target.value))}
            />
          </label>
          <label>
            Time zone
            <input
              type="text"
              value={prefs.timezone}
              onChange={(e) => set('timezone', e.target.value)}
            />
          </label>
          <button
            type="button"
            className="ghost"
            onClick={() => set('timezone', Intl.DateTimeFormat().resolvedOptions().timeZone)}
          >
            Use this device’s zone
          </button>
        </div>
      </fieldset>

      <fieldset>
        <legend>What you’re into</legend>
        <div className="chips" role="group" aria-label="Favorite categories">
          {CATEGORIES.map((c) => {
            const on = prefs.categories.includes(c);
            return (
              <button
                key={c}
                type="button"
                className="chip"
                aria-pressed={on}
                onClick={() =>
                  set(
                    'categories',
                    on ? prefs.categories.filter((x) => x !== c) : [...prefs.categories, c],
                  )
                }
              >
                {CATEGORY_LABELS[c]}
              </button>
            );
          })}
        </div>
        <TermInput
          label="Artists and performers"
          hint="Events with these performers rank near the top."
          value={prefs.artists}
          onChange={(v) => set('artists', v)}
          placeholder="Khruangbin, Bon Iver"
        />
        <TermInput
          label="Keywords"
          hint="Words in titles or descriptions that make an event more interesting."
          value={prefs.keywords}
          onChange={(v) => set('keywords', v)}
          placeholder="jazz, trivia, outdoor"
        />
        <TermInput
          label="Hide events matching"
          hint="Words or categories you never want to see, e.g. tribute, sports."
          value={prefs.blocked}
          onChange={(v) => set('blocked', v)}
        />
        <label>
          Max price
          <input
            type="number"
            min={0}
            placeholder="No limit"
            value={prefs.maxPrice ?? ''}
            onChange={(e) => set('maxPrice', e.target.value === '' ? null : Number(e.target.value))}
          />
        </label>
        {Object.keys(prefs.learned).length > 0 && (
          <div className="small">
            Learned from your 👍/👎:{' '}
            {Object.entries(prefs.learned)
              .map(
                ([term, weight]) =>
                  `${term.replace(/^\w+:/, '')} ${weight > 0 ? '+' : ''}${weight}`,
              )
              .join(', ')}
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>Sources</legend>
        <ul className="list">
          {SOURCE_HELP.map(([id, name, env]) => (
            <li key={id}>
              <span>{name}</span>
              <span className="small muted">
                {configured[id] ? 'Connected' : `Set ${env} to enable`}
              </span>
            </li>
          ))}
        </ul>
        <TermInput
          label="Extra Google Events searches"
          hint="Up to 5. “events in <home>” always runs. Each search uses about 2 of the 200 monthly calls."
          value={prefs.serpQueries}
          onChange={(v) => set('serpQueries', v.slice(0, 5))}
          placeholder="jazz in Austin, free things to do in Austin"
        />
        <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontWeight: 400 }}>
          <input
            type="checkbox"
            checked={prefs.feedIncludesFollowedVenues}
            onChange={(e) => set('feedIncludesFollowedVenues', e.target.checked)}
          />
          Calendar feed also includes every event at venues I follow
        </label>
      </fieldset>

      <div className="row">
        <button type="submit" className="primary" disabled={busy}>
          Save settings
        </button>
        <span className="status small" role="status">
          {status}
        </span>
      </div>
    </form>
  );
}
