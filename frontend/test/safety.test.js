import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { stationPopup } from '../src/Pages/stationPopup.js';

test('station names are text inside the popup element passed to Leaflet', () => {
  const { document } = new JSDOM('').window;
  const name = '<img src="banner.png"><strong>Station</strong>';
  const popup = stationPopup(name, document);
  assert.equal(popup.childNodes.length, 1);
  assert.equal(popup.firstChild.nodeType, document.TEXT_NODE);
  assert.equal(popup.textContent, name);
  assert.equal(popup.querySelector('img'), null);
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
