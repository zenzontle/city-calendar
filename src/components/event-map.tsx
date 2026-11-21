'use client';

import L from 'leaflet';
import 'leaflet.markercluster';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { useEffect, useRef } from 'react';
import { formatWhen } from '@/lib/format';
import type { ScoredEvent } from '@/lib/relevance';

interface Props {
  events: ScoredEvent[];
  home: { lat: number; lon: number; label: string } | null;
  homeZone: string;
  selectedId?: string;
  onSelect?: (id: string) => void;
  className?: string;
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function popup(event: ScoredEvent, homeZone: string) {
  const title = escapeHtml(event.title);
  // Event URLs are http(s)-only (checked when ingested).
  const link = event.url
    ? `<a href="${escapeHtml(event.url)}" target="_blank" rel="noopener noreferrer">${title}</a>`
    : title;
  return `<strong>${link}</strong><br>${escapeHtml(formatWhen(event, homeZone))}<br>${escapeHtml(event.venueName ?? '')}`;
}

/** Leaflet map of events with clustered, category-colored pins. Client-only. */
export default function EventMap({
  events,
  home,
  homeZone,
  selectedId,
  onSelect,
  className,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const cluster = useRef<L.MarkerClusterGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const homeMarker = useRef<L.Marker | null>(null);
  const fitted = useRef(false);
  const pendingFit = useRef<L.LatLngBounds | null>(null);

  useEffect(() => {
    if (!container.current || map.current) return;
    const m = L.map(container.current, { zoomControl: true }).setView([39.5, -98.35], 4);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    cluster.current = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 40,
    }).addTo(m);
    map.current = m;
    const markerIndex = markers.current;
    // The map can start hidden (the phone List/Map toggle), where Leaflet measures zero size.
    // Re-measure whenever the container resizes, and fit the pending view once it is visible.
    const resize = new ResizeObserver(() => {
      if (!container.current?.offsetWidth) return;
      m.invalidateSize();
      if (pendingFit.current) {
        m.fitBounds(pendingFit.current, { maxZoom: 13 });
        pendingFit.current = null;
      }
    });
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      m.remove();
      map.current = null;
      cluster.current = null;
      homeMarker.current = null;
      markerIndex.clear();
      fitted.current = false;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    homeMarker.current?.remove();
    homeMarker.current = null;
    if (home) {
      homeMarker.current = L.marker([home.lat, home.lon], {
        icon: L.divIcon({
          className: '',
          html: '<div class="home-pin"></div>',
          iconSize: [14, 14],
        }),
        title: `Home: ${home.label}`,
        keyboard: false,
      }).addTo(m);
      if (!fitted.current) m.setView([home.lat, home.lon], 11);
    }
  }, [home]);

  useEffect(() => {
    const group = cluster.current;
    const m = map.current;
    if (!group || !m) return;
    group.clearLayers();
    markers.current.clear();
    const points: L.LatLngExpression[] = [];
    for (const event of events) {
      if (event.lat === undefined || event.lon === undefined) continue;
      const marker = L.marker([event.lat, event.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="pin${event.starred ? ' starred' : ''}" data-cat="${event.category}"></div>`,
          iconSize: [18, 18],
        }),
        title: event.title,
        alt: event.title,
      }).bindPopup(popup(event, homeZone));
      marker.on('click', () => onSelect?.(event.id));
      markers.current.set(event.id, marker);
      group.addLayer(marker);
      points.push([event.lat, event.lon]);
    }
    if (points.length && !fitted.current) {
      const bounds = L.latLngBounds(points).pad(0.15);
      if (container.current?.offsetWidth) m.fitBounds(bounds, { maxZoom: 13 });
      else pendingFit.current = bounds;
      fitted.current = true;
    }
  }, [events, homeZone, onSelect]);

  useEffect(() => {
    if (!selectedId) return;
    const marker = markers.current.get(selectedId);
    if (marker && cluster.current)
      cluster.current.zoomToShowLayer(marker, () => marker.openPopup());
  }, [selectedId]);

  return (
    <div
      ref={container}
      className={`map ${className ?? ''}`}
      role="region"
      aria-label="Event map"
    />
  );
}
