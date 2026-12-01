import { lazy, Suspense, useEffect, useState } from 'react';
import { request } from '../api';
import { useAdaptiveUi } from '../context/useAdaptiveUi';
import { useSafeGeolocation } from '../utils/geolocation';

const MapWithPoliceStations = lazy(() => import('./MapWithPoliceStations'));

function distanceKm(lat, lng, point) {
  const radians = Math.PI / 180;
  const a = Math.sin((point.lat - lat) * radians / 2) ** 2
    + Math.cos(lat * radians) * Math.cos(point.lon * radians) * Math.sin((point.lon - lng) * radians / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export default function PoliceStation() {
  const { offline, lowData } = useAdaptiveUi();
  const { fix, captureOnce, pending, status } = useSafeGeolocation();
  const [stations, setStations] = useState(null);
  const [search, setSearch] = useState('idle');
  const [showMap, setShowMap] = useState(false);

  useEffect(() => {
    if (!fix || offline) return undefined;
    const { latitude, longitude } = fix.coords;
    const go = new AbortController();
    setSearch('loading');
    setStations(null);
    const query = '[out:json][timeout:8];node["amenity"="police"](around:5000,' + latitude + ',' + longitude + ');out body;';
    request('https://overpass-api.de/api/interpreter', {
      method: 'POST', body: query, headers: { 'Content-Type': 'text/plain' },
      signal: AbortSignal.any([go.signal, AbortSignal.timeout(10000)]),
    }).then(({ elements }) => {
      if (go.signal.aborted) return;
      if (!Array.isArray(elements)) throw new Error('Invalid station data');
      const results = elements.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon))
        .map((point) => ({
          id: point.id, lat: point.lat, lon: point.lon,
          name: typeof point.tags?.name === 'string' ? point.tags.name : 'Unnamed police station',
          km: distanceKm(latitude, longitude, point),
        })).sort((a, b) => a.km - b.km);
      setStations(results);
      setSearch('complete');
    }).catch(() => {
      if (!go.signal.aborted) setSearch('error');
    });
    return () => go.abort();
  }, [fix, offline]);

  return (
    <div className="page page-stack">
      <div className="page-intro">
        <h1>Police station directory</h1>
        <p>Search public map listings within 5 km of your location. Listings may be incomplete. For an emergency in India, call 112 directly.</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="action action-primary" disabled={offline || pending || search === 'loading'}
            onClick={captureOnce} aria-describedby="station-location-help">Find nearby stations</button>
          <a className="action action-urgent" href="tel:112">Call 112</a>
        </div>
        <p id="station-location-help" className="field-help">Searching shares a location reading with the public map directory.</p>
      </div>
      <div className="split-layout">
        <section className="panel space-y-3" aria-labelledby="nearby-title">
          <h2 id="nearby-title" className="text-xl">Nearby stations</h2>
          <div aria-live="polite" aria-busy={!offline && (pending || search === 'loading')}>
            {offline && <p className="inline-note">Connect to the internet to search again. Call 112 for urgent help.</p>}
            {!offline && pending && <p className="loading-state">Finding your location…</p>}
            {!offline && !pending && search === 'loading' && <p className="loading-state">Searching public listings…</p>}
            {!offline && !pending && search === 'idle' && <p className="empty-state">{status || 'Search to see a text list of nearby stations.'}</p>}
            {!offline && !pending && search === 'error' && <p className="inline-error">The directory is unavailable. Try again in a moment.</p>}
            {stations?.length === 0 && <p className="empty-state">No stations were found in the directory within 5 km.</p>}
            {Boolean(stations?.length) && <p className="text-sm text-muted">{stations.length} found. Distances are straight-line estimates.</p>}
          </div>
          {Boolean(stations?.length) && <ul className="space-y-2">
            {stations.map((station) => (
              <li key={station.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
                <div><p className="font-semibold">{station.name}</p><p className="text-sm text-muted">{station.km.toFixed(1)} km away</p></div>
                <a className="action action-secondary" target="_blank" rel="noopener noreferrer"
                  href={'https://www.google.com/maps/dir/?api=1&destination=' + station.lat + ',' + station.lon}
                  aria-label={'Directions to ' + station.name}>Directions</a>
              </li>
            ))}
          </ul>}
        </section>
        <section className="panel space-y-3" aria-labelledby="map-title">
          <h2 id="map-title" className="text-xl">Optional map</h2>
          {fix && showMap && !offline ? (
            <>
              <button className="action action-secondary" type="button" onClick={() => setShowMap(false)}>Hide map</button>
              <Suspense fallback={<div className="map-canvas"><p className="loading-state" role="status">Loading map…</p></div>}>
                <MapWithPoliceStations lat={fix.coords.latitude} lng={fix.coords.longitude} stations={stations || []} />
              </Suspense>
            </>
          ) : (
            <>
              <p className="text-muted">{lowData ? 'The list above works without loading map tiles.' : 'Load the interactive map to view available stations on a map.'}</p>
              <button className="action action-secondary" type="button" disabled={!fix || offline}
                onClick={() => setShowMap(true)}>Load map tiles</button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
