import { Link } from 'react-router-dom';
import { useSafeGeolocation } from '../utils/geolocation';

export default function UserLocation() {
  const { summary, status, pending, watching, gpsDenied, captureOnce, startWatching, stopAll } =
    useSafeGeolocation();

  return (
    <div className="page page-stack page-narrow">

      <h1 className="text-3xl font-bold text-ink">Your location</h1>
      <p className="text-muted">
        Check a reading on this device before choosing whether to include an expiring share in a safety alert. No address lookup is performed automatically.
      </p>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={captureOnce}
          disabled={pending}
          className="action action-primary"
        >
          Get current location
        </button>
        {!watching ? (
          <button
            type="button"
            onClick={startWatching}
            className="action action-secondary"
          >
            Watch on this device
          </button>
        ) : (
          <button
            type="button"
            onClick={stopAll}
            className="action action-secondary"
          >
            Stop watching
          </button>
        )}
      </div>

      {status && (
        <p role="status" aria-live="polite" className="text-sm text-ink">
          {status}
        </p>
      )}

      {summary && (
        <dl className="space-y-2 rounded-lg border border-line bg-panel p-4">
          <div>
            <dt className="text-xs font-medium text-muted">Coordinates</dt>
            <dd className="font-mono text-sm text-ink">{summary.coordsText}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted">Accuracy</dt>
            <dd className="text-sm text-ink">{summary.accuracyText}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted">Captured at</dt>
            <dd className="text-sm text-ink">{summary.capturedAtText}</dd>
          </div>
        </dl>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Link
          to="/emergency"
          className="action action-primary"
        >
          {gpsDenied ? 'Continue to alert without GPS' : 'Open safety alert screen'}
        </Link>
        <a
          className="action action-urgent"
          href="tel:112"
        >
          Call 112
        </a>
      </div>
    </div>
  );
}
