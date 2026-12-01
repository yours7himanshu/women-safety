import { Link } from 'react-router-dom';
import { useSafeGeolocation } from '../utils/geolocation';

export default function UserLocation() {
  const { summary, status, pending, watching, gpsDenied, captureOnce, startWatching, stopAll } =
    useSafeGeolocation();

  return (
    <main className="mx-auto max-w-xl space-y-5 px-5 pb-12 pt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-950">Rehearsal / Demo Mode</p>
        <a className="inline-flex min-h-11 items-center rounded-lg bg-red-700 px-5 font-bold text-white" href="tel:112">
          Call 112
        </a>
      </div>

      <h1 className="text-3xl font-bold text-gray-900">Your location</h1>
      <p className="text-gray-700">
        Check a reading on this device before choosing whether to include an expiring share in a safety alert. No address lookup is performed automatically.
      </p>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={captureOnce}
          disabled={pending}
          className="min-h-11 rounded-lg bg-blue-700 px-5 py-2 font-semibold text-white disabled:opacity-50"
        >
          Get current location
        </button>
        {!watching ? (
          <button
            type="button"
            onClick={startWatching}
            className="min-h-11 rounded-lg border border-blue-700 px-4 py-2 font-semibold text-blue-800"
          >
            Watch on this device
          </button>
        ) : (
          <button
            type="button"
            onClick={stopAll}
            className="min-h-11 rounded-lg border border-red-700 px-4 py-2 font-semibold text-red-800"
          >
            Stop watching
          </button>
        )}
      </div>

      {status && (
        <p role="status" aria-live="polite" className="text-sm text-gray-800">
          {status}
        </p>
      )}

      {summary && (
        <dl className="space-y-2 rounded-lg border border-gray-200 bg-white p-4">
          <div>
            <dt className="text-xs font-medium text-gray-600">Coordinates</dt>
            <dd className="font-mono text-sm text-gray-900">{summary.coordsText}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-gray-600">Accuracy</dt>
            <dd className="text-sm text-gray-900">{summary.accuracyText}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-gray-600">Captured at</dt>
            <dd className="text-sm text-gray-900">{summary.capturedAtText}</dd>
          </div>
        </dl>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Link
          to="/emergency"
          className="inline-flex min-h-11 items-center rounded-lg bg-pink-700 px-5 font-semibold text-white"
        >
          {gpsDenied ? 'Continue to alert without GPS' : 'Open safety alert screen'}
        </Link>
        <a
          className="inline-flex min-h-11 items-center rounded-lg bg-red-700 px-5 font-bold text-white"
          href="tel:112"
        >
          Call 112
        </a>
      </div>
    </main>
  );
}
