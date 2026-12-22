import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RoadIndex, type RoadGraph } from '../courier-route/router';
import { buildVectorStyle, isDarkTheme, loadPaxtachiArchive } from '../lib/pmtilesMap';
import type { MapPoint } from '../lib/types';

const FOOD = '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>';
const HOME = '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>';
const pin = (cls: string, body: string): HTMLDivElement => {
  const el = document.createElement('div');
  el.className = `courier-map-pin ${cls}`;
  el.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  return el;
};

/** The streets are fetched once, after the map is on screen; without them the map simply has no line. */
let roads: Promise<RoadIndex | null> | null = null;
const loadRoads = (): Promise<RoadIndex | null> => (roads ??= fetch(new URL('map/paxtachi-roads.json', document.baseURI).href)
  .then(r => (r.ok ? (r.json() as Promise<RoadGraph>) : null)).then(g => (g ? new RoadIndex(g) : null)).catch(() => { roads = null; return null; }));

/**
 * The way from the restaurant to the door, in the round picture of the order screen. It shows two places and the road between them, never where
 * the courier is: nobody reports a taxi's position. Not interactive. Anything that fails shows `fallback` instead.
 */
export default function WayMap({ from, to, walk, fallback }: { from: MapPoint; to: MapPoint; walk: boolean; fallback: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    let map: maplibregl.Map | null = null;
    void (async () => {
      try {
        const url = await loadPaxtachiArchive();
        if (gone || !box.current) return;
        const bounds = new maplibregl.LngLatBounds([from.lng, from.lat], [from.lng, from.lat]).extend([to.lng, to.lat]);
        const m = new maplibregl.Map({ container: box.current, style: buildVectorStyle(url, isDarkTheme(), false), bounds, fitBoundsOptions: { padding: 62, maxZoom: 16.5 }, interactive: false, attributionControl: false });
        map = m;
        new maplibregl.Marker({ element: pin('rest', FOOD), anchor: 'center' }).setLngLat([from.lng, from.lat]).addTo(m);
        new maplibregl.Marker({ element: pin('cust', HOME), anchor: 'center' }).setLngLat([to.lng, to.lat]).addTo(m);
        m.on('load', () => {
          void loadRoads().then(index => {
            const way = gone ? null : index?.route(from, to, walk ? 'FOOT' : 'CAR');
            if (!way || way.fallbackStraight || way.coords.length < 2) return; // a straight line across houses would be a lie
            m.addSource('way', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: way.coords } } });
            m.addLayer({ id: 'way', type: 'line', source: 'way', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#12a575', 'line-width': 6 } });
            const all = way.coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(bounds.getSouthWest(), bounds.getNorthEast()));
            m.fitBounds(all, { padding: 62, maxZoom: 16.5, duration: 0 });
          });
        });
      } catch (err) {
        console.warn('[map] the way could not be drawn', err);
        if (!gone) setFailed(true);
      }
    })();
    return () => { gone = true; map?.remove(); };
  }, [from.lat, from.lng, to.lat, to.lng, walk]);
  return failed ? <>{fallback}</> : <div className="waymap" ref={box} aria-hidden />;
}
