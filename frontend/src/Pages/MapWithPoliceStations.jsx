import PropTypes from 'prop-types';
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { stationPopup } from './stationPopup';

export default function MapWithPoliceStations({ lat, lng, stations }) {
  const container = useRef(null);
  const markers = useRef(null);

  useEffect(() => {
    const map = L.map(container.current, { scrollWheelZoom: false }).setView([lat, lng], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(map);
    markers.current = L.layerGroup().addTo(map);
    return () => { markers.current = null; map.remove(); };
  }, [lat, lng]);

  useEffect(() => {
    const group = markers.current;
    if (!group) return;
    group.clearLayers();
    stations.forEach((station) => {
      L.marker([station.lat, station.lon], { alt: station.name })
        .addTo(group)
        .bindPopup(stationPopup(station.name, document));
    });
  }, [lat, lng, stations]);

  return <div ref={container} className="map-canvas" aria-label="Interactive map of nearby police stations" role="region" />;
}

MapWithPoliceStations.propTypes = {
  lat: PropTypes.number.isRequired,
  lng: PropTypes.number.isRequired,
  stations: PropTypes.arrayOf(PropTypes.shape({
    lat: PropTypes.number.isRequired, lon: PropTypes.number.isRequired, name: PropTypes.string.isRequired,
  })).isRequired,
};
