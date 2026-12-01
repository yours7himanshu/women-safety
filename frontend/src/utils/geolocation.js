import { useCallback, useEffect, useRef, useState } from 'react';

export function isValidCoordinatePair(coords) {
  return Boolean(
    coords &&
      typeof coords.latitude === 'number' &&
      Number.isFinite(coords.latitude) && Math.abs(coords.latitude) <= 90 &&
      typeof coords.longitude === 'number' &&
      Number.isFinite(coords.longitude) && Math.abs(coords.longitude) <= 180,
  );
}

export function toPositionPayload(fix) {
  if (!fix || !isValidCoordinatePair(fix.coords)) return null;
  const accuracy =
    typeof fix.coords.accuracy === 'number' && Number.isFinite(fix.coords.accuracy) && fix.coords.accuracy >= 0
      ? fix.coords.accuracy
      : 0;
  const ts = typeof fix.timestamp === 'number' && Number.isFinite(fix.timestamp) ? fix.timestamp : Date.now();
  return {
    lat: fix.coords.latitude,
    lon: fix.coords.longitude,
    accuracy,
    capturedAt: new Date(ts).toISOString(),
  };
}

export function formatFixSummary(fix) {
  if (!fix || !isValidCoordinatePair(fix.coords)) return null;
  const accuracy =
    typeof fix.coords.accuracy === 'number' && Number.isFinite(fix.coords.accuracy)
      ? Math.round(fix.coords.accuracy)
      : null;
  const ts = typeof fix.timestamp === 'number' && Number.isFinite(fix.timestamp) ? fix.timestamp : Date.now();
  return {
    coordsText: `${fix.coords.latitude.toFixed(5)}, ${fix.coords.longitude.toFixed(5)}`,
    accuracyText: accuracy !== null ? `About ${accuracy} m` : 'Accuracy unavailable',
    capturedAtText: new Date(ts).toLocaleTimeString(),
  };
}

export function createGeolocationManager(geo = globalThis.navigator?.geolocation) {
  const watches = new Set();
  const timers = new Set();
  let generation = 0;

  function clearAll() {
    generation += 1;
    for (const watchId of watches) {
      if (geo?.clearWatch) geo.clearWatch(watchId);
    }
    watches.clear();
    for (const timerId of timers) {
      clearTimeout(timerId);
    }
    timers.clear();
  }

  function startSingleFix(onSuccess, onError, timeoutMs = 10000) {
    if (!geo?.getCurrentPosition) {
      onError({ code: 2, denied: false, message: 'Location is unavailable on this device.' });
      return () => {};
    }
    const current = generation;
    let settled = false;
    const timerId = setTimeout(() => {
      if (settled || current !== generation) return;
      settled = true;
      timers.delete(timerId);
      onError({ code: 3, denied: false, message: 'Location request timed out. You can still alert contacts without GPS.' });
    }, timeoutMs + 500);
    timers.add(timerId);

    geo.getCurrentPosition(
      (position) => {
        if (settled || current !== generation) return;
        settled = true;
        clearTimeout(timerId);
        timers.delete(timerId);
        if (!isValidCoordinatePair(position?.coords)) {
          onError({ code: 2, denied: false, message: 'Received an unusable location reading.' });
          return;
        }
        onSuccess({
          coords: {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy ?? 0,
          },
          timestamp: position.timestamp || Date.now(),
        });
      },
      (err) => {
        if (settled || current !== generation) return;
        settled = true;
        clearTimeout(timerId);
        timers.delete(timerId);
        const denied = err?.code === 1;
        onError({
          code: err?.code ?? 2,
          denied,
          message: denied
            ? 'Location permission denied. You can still send an alert without GPS or call 112.'
            : 'Location is unavailable. You can still send an alert without GPS.',
        });
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );

    return () => {
      settled = true;
      clearTimeout(timerId);
      timers.delete(timerId);
    };
  }

  function startWatch(onSuccess, onError, timeoutMs = 10000) {
    clearAll();
    if (!geo?.watchPosition) {
      onError({ code: 2, denied: false, message: 'Continuous location updates are unavailable on this device.' });
      return;
    }
    const current = generation;
    const watchId = geo.watchPosition(
      (position) => {
        if (current !== generation || !isValidCoordinatePair(position?.coords)) return;
        onSuccess({
          coords: {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy ?? 0,
          },
          timestamp: position.timestamp || Date.now(),
        });
      },
      (err) => {
        if (current !== generation) return;
        const denied = err?.code === 1;
        clearAll();
        onError({
          code: err?.code ?? 2,
          denied,
          message: denied
            ? 'Location permission denied. You can still send an alert without GPS or call 112.'
            : 'Location updates stopped because a fix could not be obtained.',
        });
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
    watches.add(watchId);
  }

  return {
    clearAll,
    startSingleFix,
    startWatch,
    getActiveCount: () => ({ watches: watches.size, timers: timers.size }),
  };
}

export function useSafeGeolocation(onUpdate) {
  const managerRef = useRef(null);
  if (!managerRef.current) {
    managerRef.current = createGeolocationManager();
  }
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  const [fix, setFix] = useState(null);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const [watching, setWatching] = useState(false);
  const [gpsDenied, setGpsDenied] = useState(false);

  const stopAll = useCallback(() => {
    managerRef.current?.clearAll();
    setStatus("Live updates stopped.");
    setPending(false);
    setWatching(false);
  }, []);

  useEffect(() => () => managerRef.current?.clearAll(), []);

  const captureOnce = useCallback(() => {
    managerRef.current.clearAll();
    setWatching(false);
    setPending(true);
    setGpsDenied(false);
    setStatus('Finding your location…');
    managerRef.current.startSingleFix(
      (nextFix) => {
        setFix(nextFix);
        setStatus('Location fix captured on this device.');
        setPending(false);
        setGpsDenied(false);
        onUpdateRef.current?.(nextFix);
      },
      (err) => {
        setFix(null);
        setStatus(err.message);
        setPending(false);
        setGpsDenied(Boolean(err.denied));
      },
    );
  }, []);

  const startWatching = useCallback(() => {
    setPending(true);
    setWatching(true);
    setGpsDenied(false);
    setStatus('Listening for location updates…');
    managerRef.current.startWatch(
      (nextFix) => {
        setFix(nextFix);
        setStatus('Latest location updated.');
        setPending(false);
        setGpsDenied(false);
        onUpdateRef.current?.(nextFix);
      },
      (err) => {
        setWatching(false);
        setPending(false);
        setStatus(err.message);
        setGpsDenied(Boolean(err.denied));
      },
    );
  }, []);

  return {
    fix,
    summary: formatFixSummary(fix),
    status,
    pending,
    watching,
    gpsDenied,
    captureOnce,
    startWatching,
    stopAll,
  };
}
