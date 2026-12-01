import PropTypes from 'prop-types';
import AdaptiveMedia from '../Components/AdaptiveMedia';
import policePhoto from '../Components/Assets/police-directory.webp';
import { FiMapPin } from 'react-icons/fi';
import { stationResults } from './stationResults';
import { lazy, Suspense, useEffect, useState } from 'react';
import { request } from '../api';
import { useAdaptiveUi } from '../context/useAdaptiveUi';
import { useSafeGeolocation } from '../utils/geolocation';

const MapWithPoliceStations = lazy(() => import('./MapWithPoliceStations'));


export default function PoliceStation({ embedded = false }) {
  const Heading = embedded ? 'h3' : 'h1';
  const { offline, lowData } = useAdaptiveUi();
  const { fix, captureOnce, pending, status } = useSafeGeolocation();
  const [stations, setStations] = useState(null);
  const [search, setSearch] = useState('idle');
  const [showMap, setShowMap] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [loadArchive, setLoadArchive] = useState(false);
  const [archived, setArchived] = useState(false);

  useEffect(() => {
    if (!fix || offline) return undefined;
    const { latitude, longitude } = fix.coords;
    const go = new AbortController();
    setSearch('loading');
    setStations(null);
    const query = '[out:json][timeout:15];nwr["amenity"="police"](around:5000,' + latitude + ',' + longitude + ');out center;';
    setArchived(false);
    async function findStations() {
      if (!loadArchive) {
        try {
          const data = await request('https://overpass-api.de/api/interpreter', {
            method: 'POST', body: new URLSearchParams({ data: query }).toString(),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
            signal: AbortSignal.any([go.signal, AbortSignal.timeout(10000)]),
          });
          if (data.remark) throw new Error('Incomplete live directory response');
          return stationResults(data.elements, latitude, longitude);
        } catch (error) {
          if (go.signal.aborted || lowData || latitude < 6 || latitude > 38 || longitude < 68 || longitude > 98) throw error;
        }
      }
      const data = await request('https://raw.githubusercontent.com/yashveeeeeeer/india-geodata/149ef3603782eaa4983784637fae930cedc58679/data/police/stations/INDIA_POLICE_STATIONS.geojson', {
        signal: AbortSignal.any([go.signal, AbortSignal.timeout(20000)]),
      });
      const nearby = data.features.flatMap(({ geometry, properties, id }) => {
        if (geometry?.type !== 'Point') return [];
        const [lon, lat] = geometry.coordinates;
        if (Math.abs(lat - latitude) > 0.05 || Math.abs(lon - longitude) > 0.07) return [];
        return [{ id, type: 'archive', lat, lon, tags: { name: properties.ps } }];
      });
      if (!go.signal.aborted) setArchived(true);
      return stationResults(nearby, latitude, longitude).filter(station => station.km <= 5);
    }
    findStations().then(results => {
      if (go.signal.aborted) return;
      setStations(results);
      setSearch('complete');
    }).catch(() => {
      if (!go.signal.aborted) setSearch('error');
    });
    return () => go.abort();
  }, [fix, offline, lowData, loadArchive]);

  return (
    <div className={embedded ? "embedded-tool page-stack" : "page page-stack"}>
      <div className="directory-banner"><div className="page-intro"><span className="section-label"><FiMapPin aria-hidden="true" /> Local directory</span>
        <Heading>Find a police station</Heading>
        <p>Search public map listings within 5 km of your location. Listings may be incomplete. For an emergency in India, call 112 directly.</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="action action-primary" disabled={offline || pending || search === 'loading'}
            onClick={() => { setStations(null); setSearch('idle'); setLoadArchive(false); setSelectedId(null); setShowMap(!lowData); captureOnce(); }} aria-describedby="station-location-help">Find nearby stations</button>
          <a className="action action-urgent" href="tel:112">Call 112</a>
        </div>
        <p id="station-location-help" className="field-help">Searching sends a reading to Overpass. The map uses OpenStreetMap tiles.</p>
      </div>
      <AdaptiveMedia source={policePhoto} description="" className="directory-photo" /></div>
      <div className="split-layout">
        <section className="panel space-y-3" aria-labelledby="nearby-title">
          <h2 id="nearby-title" className="text-xl">Nearby stations</h2>
          <div aria-live="polite" aria-busy={!offline && (pending || search === 'loading')}>
            {offline && <p className="inline-note">Connect to the internet to search again. Call 112 for urgent help.</p>}
            {!offline && pending && <p className="loading-state">Finding your location…</p>}
            {!offline && !pending && search === 'loading' && <p className="loading-state">Searching public listings…</p>}
            {!offline && !pending && search === 'idle' && <p className="empty-state">{status || 'Search to see a text list of nearby stations.'}</p>}
            {!offline && !pending && search === 'error' && fix && <p className="inline-error">The directory is unavailable. Retry the search or <a className="text-link" href={"https://www.google.com/maps/search/police+station/@" + fix.coords.latitude + "," + fix.coords.longitude + ",14z"} target="_blank" rel="noreferrer">open the area in Google Maps</a>.</p>}
            {archived && <p className="inline-note">Live listings are unavailable. These locations come from the <a className="text-link" href="https://yashveeeeeeer.github.io/india-geodata/" target="_blank" rel="noreferrer">2019 India police station directory</a>. Confirm before travelling.</p>}
            {search === 'error' && lowData && fix && !offline && !loadArchive && <button type="button" className="action action-secondary" onClick={() => setLoadArchive(true)}>Load India directory (5 MB)</button>}
            {stations?.length === 0 && <p className="empty-state">No stations were found in the directory within 5 km.</p>}
            {Boolean(stations?.length) && <p className="text-sm text-muted">{stations.length} found. Distances are straight-line estimates.</p>}
          </div>
          {Boolean(stations?.length) && <ul className="space-y-2">
            {stations.map((station, index) => (
              <li key={station.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
                <span className="station-rank">{index + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold">{station.name}</p>
                  <p className="text-sm text-muted">{station.km.toFixed(1)} km away</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className="action action-secondary" onClick={() => { setSelectedId(station.id); setShowMap(true); document.getElementById("map-title")?.scrollIntoView({ block: "center" }); }}>Show pin</button>
                  <a className="text-link" target="_blank" rel="noopener noreferrer"
                    href={'https://www.google.com/maps/dir/?api=1&destination=' + station.lat + ',' + station.lon}
                    aria-label={'Directions to ' + station.name}>Directions</a>
                </div>
              </li>
            ))}
          </ul>}
        </section>
        <section className="panel space-y-3" aria-labelledby="map-title">
          <h2 id="map-title" className="text-xl">Station map</h2>
          {fix && showMap && !offline ? (
            <>
              <button className="action action-secondary" type="button" onClick={() => setShowMap(false)}>Hide map</button>
              <Suspense fallback={<div className="map-canvas"><p className="loading-state" role="status">Loading map…</p></div>}>
                <MapWithPoliceStations lat={fix.coords.latitude} lng={fix.coords.longitude} accuracy={fix.coords.accuracy} selectedId={selectedId} stations={stations || undefined} />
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

PoliceStation.propTypes = { embedded: PropTypes.bool };
