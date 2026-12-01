import { lazy, Suspense, useState } from 'react';
import PropTypes from 'prop-types';
import { useAdaptiveUi } from '../context/useAdaptiveUi';

const Map = lazy(() => import('../Pages/MapWithPoliceStations'));
export default function PositionMap({ lat, lng, accuracy, label, opened = false }) {
  const { offline, lowData } = useAdaptiveUi();
  const [visible, setVisible] = useState(opened && !lowData);
  return <div className="position-panel">
    <div className="map-controls"><strong>{label}</strong>
      <button type="button" className="action action-secondary" disabled={offline} aria-expanded={visible && !offline}
        onClick={() => setVisible(value => !value)}>{visible ? 'Hide map' : 'Show on map'}</button></div>
    {visible && !offline && <Suspense fallback={<p role="status">Loading map…</p>}><Map lat={lat} lng={lng} accuracy={accuracy} label={label} /></Suspense>}
    <p className="field-help">{offline ? 'Map tiles require a connection.' : 'Map tiles are supplied by OpenStreetMap for the area shown.'}</p>
  </div>;
}
PositionMap.propTypes = { lat: PropTypes.number.isRequired, lng: PropTypes.number.isRequired, accuracy: PropTypes.number, label: PropTypes.string.isRequired, opened: PropTypes.bool };
