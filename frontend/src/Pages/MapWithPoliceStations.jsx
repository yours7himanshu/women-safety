import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { stationPopup } from './stationPopup';

const empty = [];

export default function MapWithPoliceStations({ lat, lng, accuracy = 0, label = 'Your location', stations = empty, selectedId }) {
  const container = useRef(null);
  const layers = useRef(null);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    const map = L.map(container.current, { scrollWheelZoom: false });
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, referrerPolicy: 'strict-origin',
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(map);
    tiles.on('loading', () => setTileError(false));
    tiles.on('tileerror', () => setTileError(true));
    const positionIcon = L.divIcon({
      className: 'position-pin', iconSize: [22, 22], iconAnchor: [11, 11],
    });
    const location = L.marker([0, 0], { icon: positionIcon, zIndexOffset: 1200 });
    const radius = L.circle([0, 0], { radius: 0, color: '#087da2', fillOpacity: 0.09, weight: 1 });
    radius.addTo(map);
    location.addTo(map);
    layers.current = { map, radius, location, group: L.layerGroup().addTo(map), pins: new Map() };
    const resize = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    resize.observe(container.current);
    return () => { resize.disconnect(); layers.current = null; tiles.off('loading tileerror'); map.remove(); };
  }, []);

  useEffect(() => {
    const { map, location, radius } = layers.current;
    location.setLatLng([lat, lng]).bindTooltip(stationPopup(label, document), {
      permanent: true, direction: 'top', offset: [0, -13], className: 'position-caption',
    });
    location.getElement()?.setAttribute('aria-label', label);
    radius.setLatLng([lat, lng]).setRadius(accuracy);
    if (stations.length) {
      map.fitBounds([[lat, lng], ...stations.map(s => [s.lat, s.lon])], { padding: [26, 26], maxZoom: 15, animate: false });
    } else {
      map.setView([lat, lng], map.getZoom() ?? 15, { animate: false });
    }
  }, [lat, lng, label, accuracy, stations]);

  useEffect(() => {
    const { group, pins } = layers.current;
    group.clearLayers();
    pins.clear();
    stations.forEach((station, index) => {
      const number = document.createElement('span');
      number.textContent = String(index + 1);
      const icon = L.divIcon({ className: 'station-pin', html: number, iconSize: [32, 32], iconAnchor: [16, 16] });
      const pin = L.marker([station.lat, station.lon], { icon, alt: station.name, title: station.name })
        .addTo(group).bindPopup(stationPopup(station.name, document));
      pins.set(station.id, pin);
    });
  }, [stations]);

  useEffect(() => {
    const { pins, map } = layers.current;
    const marker = pins.get(selectedId);
    if (marker) { map.setView(marker.getLatLng(), 15); marker.openPopup(); }
  }, [selectedId, stations]);

  return <div>
    <div ref={container} className="map-canvas" aria-label={stations.length ? 'Map of your location and numbered police stations' : label + ' map'} role="region" />
    <div className="map-key"><span><i className="key-position" />{label}</span>
      {stations.length > 0 && <span><i className="key-station" />Police station</span>}
      <button type="button" className="text-link" onClick={() => layers.current?.map.setView([lat, lng], 16)}>Centre on location</button>
    </div>
    {tileError && <p className="field-help" role="status">Some map tiles could not load. Text location details remain available.</p>}
  </div>;
}
MapWithPoliceStations.propTypes = {
  lat: PropTypes.number.isRequired, lng: PropTypes.number.isRequired, accuracy: PropTypes.number, label: PropTypes.string,
  selectedId: PropTypes.string, stations: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired, lat: PropTypes.number.isRequired, lon: PropTypes.number.isRequired, name: PropTypes.string.isRequired,
  })),
};
