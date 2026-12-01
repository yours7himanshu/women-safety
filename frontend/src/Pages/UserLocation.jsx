import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { FiCompass, FiNavigation, FiPhone } from 'react-icons/fi';
import PositionMap from '../Components/PositionMap';
import { useSafeGeolocation } from '../utils/geolocation';

export default function UserLocation({ embedded = false }) {
  const Heading = embedded ? 'h3' : 'h1';
  const { fix, summary, status, pending, watching, gpsDenied, captureOnce, startWatching, stopAll } = useSafeGeolocation();
  return <div className={embedded ? "embedded-tool page-stack" : "page page-stack"}>
    <div className="location-intro page-intro">
      <span className="section-label"><FiCompass /> Device location</span>
      <Heading>Live location</Heading>
      <p>Take a single reading or watch your position move while this page is open. Viewing this map loads OpenStreetMap tiles for your area.</p>
      <div className="hero-actions">
        <button className="action action-primary" type="button" disabled={pending && !watching} onClick={watching ? stopAll : startWatching}>
          <FiNavigation />{watching ? 'Stop watching' : 'Track me on the map'}
        </button>
        <button className="action action-secondary" type="button" disabled={pending} onClick={captureOnce}>Get current location</button>
      </div>
    </div>
    <p role="status" className="text-muted">{status || 'Choose an option to request location access.'}</p>
    {fix && summary && <div className="location-results">
      <PositionMap lat={fix.coords.latitude} lng={fix.coords.longitude} accuracy={fix.coords.accuracy} label={watching ? 'Tracking your location' : 'Last location reading'} opened />
      <section className="panel"><h2>Latest reading</h2><dl className="reading-list">
        <div><dt>Coordinates</dt><dd>{summary.coordsText}</dd></div>
        <div><dt>Accuracy</dt><dd>{summary.accuracyText}</dd></div>
        <div><dt>Captured at</dt><dd>{summary.capturedAtText}</dd></div>
      </dl></section>
    </div>}
    <div className="hero-actions">
      <Link className="action action-secondary" to="/emergency">{gpsDenied ? 'Continue to alert without GPS' : 'Open safety alert screen'}</Link>
      <a className="action call-action" href="tel:112"><FiPhone />Call 112</a>
    </div>
  </div>;
}

UserLocation.propTypes = { embedded: PropTypes.bool };
