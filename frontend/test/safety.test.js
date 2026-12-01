import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { stationResults } from '../src/Pages/stationResults.js';
import { stationPopup } from '../src/Pages/stationPopup.js';
import {
  createGeolocationManager,
  formatFixSummary,
  isValidCoordinatePair,
  toPositionPayload,
} from '../src/utils/geolocation.js';

test('station names are text inside the popup element passed to Leaflet', () => {
  const { document } = new JSDOM('').window;
  const name = '<img src="banner.png"><strong>Station</strong>';
  const popup = stationPopup(name, document);
  assert.equal(popup.childNodes.length, 1);
  assert.equal(popup.firstChild.nodeType, document.TEXT_NODE);
  assert.equal(popup.textContent, name);
  assert.equal(popup.querySelector('img'), null);
});

test('geolocation helpers accept zero-valued coordinates and reject missing/NaN values', () => {
  assert.equal(isValidCoordinatePair({ latitude: 0, longitude: 0 }), true);
  assert.equal(isValidCoordinatePair({ latitude: 0, longitude: -0 }), true);
  assert.equal(isValidCoordinatePair({ latitude: Number.NaN, longitude: 0 }), false);
  assert.equal(isValidCoordinatePair(null), false);

  const zeroFix = {
    coords: { latitude: 0, longitude: 0, accuracy: 0 },
    timestamp: 1700000000000,
  };
  const payload = toPositionPayload(zeroFix);
  assert.deepEqual(payload, {
    lat: 0,
    lon: 0,
    accuracy: 0,
    capturedAt: new Date(1700000000000).toISOString(),
  });
  const summary = formatFixSummary(zeroFix);
  assert.equal(summary.coordsText, '0.00000, 0.00000');
  assert.equal(summary.accuracyText, 'About 0 m');
  assert.ok(summary.capturedAtText.length > 0);
});

test('geolocation manager clears all watches and timers on stop or error', () => {
  const clearedWatches = [];
  let nextId = 10;
  let errorCallback = null;
  const fakeGeo = {
    getCurrentPosition(_ok, err) {
      errorCallback = err;
    },
    watchPosition() {
      nextId += 1;
      return nextId;
    },
    clearWatch(id) {
      clearedWatches.push(id);
    },
  };

  const manager = createGeolocationManager(fakeGeo);
  manager.startWatch(() => {}, () => {});
  assert.deepEqual(manager.getActiveCount(), { watches: 1, timers: 0 });
  manager.startWatch(() => {}, () => {});
  assert.deepEqual(clearedWatches, [11]);
  assert.deepEqual(manager.getActiveCount(), { watches: 1, timers: 0 });

  let denial = null;
  manager.startSingleFix(() => {}, (e) => { denial = e; }, 5000);
  assert.equal(manager.getActiveCount().timers, 1);
  errorCallback({ code: 1 });
  assert.equal(denial.denied, true);
  assert.equal(manager.getActiveCount().timers, 0);

  manager.clearAll();
  assert.deepEqual(clearedWatches, [11, 12]);
  assert.deepEqual(manager.getActiveCount(), { watches: 0, timers: 0 });
});

test('production frontend build has no embedded email addresses', async () => {
  const dist = new URL('../dist/', import.meta.url);
  const files = (await readdir(dist, { recursive: true })).filter((path) => /\.(?:js|css|html|json|svg|map)$/i.test(path));
  assert.ok(files.some((path) => path.endsWith('.js')));
  for (const path of files) {
    const contents = await readFile(new URL(path.replaceAll('\\', '/'), dist), 'utf8');
    assert.equal(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(contents), false, 'Email address embedded in ' + path);
  }
});

test('PWA manifest, offline 112 fallback, and service worker exclude private APIs and offline replay', async () => {
  const dist = new URL('../dist/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', dist), 'utf8'));
  assert.equal(manifest.short_name, 'ProtectHerZone');
  assert.equal(manifest.display, 'standalone');

  const offlineHtml = await readFile(new URL('offline-112.html', dist), 'utf8');
  assert.match(offlineHtml, /href="tel:112"/);
  assert.match(offlineHtml, /never caches private contacts|silently replays/i);

  const swSource = await readFile(new URL('sw.js', dist), 'utf8');
  assert.match(swSource, /request\.method !== 'GET'/);
  assert.match(swSource, /startsWith\('\/api\/'\)/);
  assert.match(swSource, /offline-112\.html/);
  assert.equal(/BackgroundSync|syncManager/i.test(swSource), false);
});

test('police stations mapped as nodes, ways and relations have distinct numbered-list identities', () => {
  const results = stationResults([
    { type: 'way', id: 4, center: { lat: 0.01, lon: 0 } },
    { type: 'node', id: 4, lat: 0, lon: 0 },
    { type: 'relation', id: 4, center: { lat: 0.02, lon: 0 } },
    { type: 'node', id: 5, lat: 94, lon: 0 },
  ], 0, 0);
  assert.deepEqual(results.map(s => s.id), ['node/4', 'way/4', 'relation/4']);
  assert.equal(results[0].km, 0);
});

test('a stopped location watch cannot publish a late GPS fix', () => {
  let publish;
  const manager = createGeolocationManager({ watchPosition(success) { publish = success; return 1; }, clearWatch() {} });
  let fixes = 0;
  manager.startWatch(() => { fixes++; }, assert.fail);
  manager.clearAll();
  publish({ coords: { latitude: 0, longitude: 0 } });
  assert.equal(fixes, 0);
});
