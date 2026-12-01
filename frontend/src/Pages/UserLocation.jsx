import { useState } from 'react';

export default function UserLocation() {
  const [fix, setFix] = useState(null);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);

  function locate() {
    if (!navigator.geolocation) {
      setStatus('Location is unavailable on this device.');
      return;
    }
    setPending(true);
    setStatus('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        setFix({ coords, timestamp });
        setStatus('Location available on this screen.');
        setPending(false);
      },
      () => {
        setFix(null);
        setStatus('Location is unavailable. Check device permissions and try again.');
        setPending(false);
      },
      { timeout: 10000, maximumAge: 0 },
    );
  }

  return (
    <main className="mx-auto max-w-xl space-y-5 px-5 pb-12 pt-24">
      <h1 className="text-3xl font-bold">Your location</h1>
      <p>View a location reading on this device.</p>
      <button type="button" onClick={locate} disabled={pending} className="rounded bg-blue-700 px-5 py-3 text-white">
        Get current location
      </button>
      <p role="status">{status}</p>
      {fix && (
        <dl>
          <dt>Coordinates</dt>
          <dd>{fix.coords.latitude.toFixed(5)}, {fix.coords.longitude.toFixed(5)}</dd>
          <dt>Accuracy</dt>
          <dd>About {Math.round(fix.coords.accuracy)} m</dd>
          <dt>Captured at</dt>
          <dd>{new Date(fix.timestamp).toLocaleTimeString()}</dd>
        </dl>
      )}
      <a className="inline-block rounded bg-red-700 px-5 py-3 font-bold text-white" href="tel:112">Call 112</a>
    </main>
  );
}
