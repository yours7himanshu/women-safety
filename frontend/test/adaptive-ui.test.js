import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { resolveAdaptiveUi } from '../src/context/adaptivePreferences.js';

const file = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('offline, save-data, 2g and explicit preference independently enable low-data mode', () => {
  assert.equal(resolveAdaptiveUi({ connection: { effectiveType: '4g' } }).lowData, false);
  for (const input of [
    { online: false }, { connection: { saveData: true } },
    { connection: { effectiveType: '2g' } }, { connection: { effectiveType: 'slow-2g' } },
    { lowDataRequested: true },
  ]) assert.equal(resolveAdaptiveUi(input).lowData, true);
  assert.deepEqual(
    { offline: resolveAdaptiveUi({ online: false }).offline, constrained: resolveAdaptiveUi({ online: false }).networkConstrained },
    { offline: true, constrained: false },
  );
});

test('appearance follows system defaults and honours explicit theme overrides', () => {
  assert.equal(resolveAdaptiveUi().themePreference, 'system');
  assert.equal(resolveAdaptiveUi().theme, 'light');
  assert.equal(resolveAdaptiveUi({ prefersDark: true }).theme, 'dark');
  assert.equal(resolveAdaptiveUi({ prefersDark: true, theme: 'light' }).theme, 'light');
  assert.equal(resolveAdaptiveUi({ theme: 'dark' }).theme, 'dark');
  assert.equal(resolveAdaptiveUi({ theme: 'unknown' }).themePreference, 'system');
  const value = resolveAdaptiveUi({ prefersReducedMotion: true, prefersContrast: true });
  assert.equal(value.reducedMotion, true);
  assert.equal(value.moreContrast, true);
});

test('home, SOS, guide and station routes split from entry and load Leaflet only on map request', async () => {
  const manifest = JSON.parse(await file('dist/.vite/manifest.json'));
  const root = manifest['index.html'];
  const routeNames = [
    'src/Pages/Shop.jsx', 'src/Components/EmergencyButton/Emergency.jsx',
    'src/Pages/SafetyGuide.jsx', 'src/Pages/PoliceStation.jsx',
  ];
  const mapName = 'src/Pages/MapWithPoliceStations.jsx';
  assert.ok(root.isEntry);
  for (const name of routeNames) {
    assert.ok(root.dynamicImports.includes(name));
    assert.ok(manifest[name].isDynamicEntry);
  }
  const staticImports = (name) => (manifest[name]?.imports || []).flatMap((dependency) => [dependency, ...staticImports(dependency)]);
  for (const name of ['index.html', ...routeNames]) {
    assert.equal(staticImports(name).includes(mapName), false);
  }
  assert.ok(manifest[routeNames.at(-1)].dynamicImports.includes(mapName));
  assert.ok(manifest[mapName].css.length);
});

test('shell exposes accessible landmarks, skip link and public 112, without overflow masking', async () => {
  const [app, nav, home, footer, emergency, css] = await Promise.all([
    'src/App.jsx', 'src/Components/Navbar/Navbar.jsx', 'src/Components/Hero/Hero.jsx',
    'src/Components/Footer/Footer.jsx', 'src/Components/EmergencyButton/Emergency.jsx', 'src/index.css',
  ].map(file));
  assert.match(app, /href="#main-content">Skip to main content/);
  assert.match(app, /<main id="main-content" tabIndex=\{-1\}>/);
  assert.match(nav, /<header\b/);
  assert.match(nav, /<nav className="mobile-dock" aria-label="Quick actions">\s*<a href="tel:112"/);
  assert.match(nav, /Rehearsal \/ Demo Mode/);
  assert.match(home, /href="tel:112"/);
  assert.match(footer, /<footer\b/);
  assert.match(emergency, /<ul aria-live="polite"/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /:focus-visible/);
  assert.doesNotMatch(app + emergency + css, /(?:w-80|w-\[20rem\]|overflow-x:\s*hidden)/);
});

test('critical forms have explicit labels and descriptions for their associated controls', async () => {
  for (const page of [
    'Pages/LoginSignUp', 'Pages/SignUp', 'Pages/FamilyContactForm', 'Pages/InviteResponse',
    'Pages/JourneyCheckIn', 'Pages/SafetyGuide', 'Components/EmergencyButton/Emergency',
    'Components/Navbar/Navbar', 'Components/NewsLetter/NewsLetter',
  ]) {
    const source = await file('src/' + page + '.jsx');
    for (const [control] of source.matchAll(/<input\b[\s\S]*?\/>|<(select|textarea)\b[\s\S]*?<\/\1>/g)) {
      const id = control.match(/\bid=("[^"]+"|\{[^}]+\})/);
      assert.ok(id, page + ' control requires an id');
      assert.ok(source.includes('htmlFor=' + id[1]), page + ' missing an explicit label for ' + id[1]);
      assert.match(control, /aria-describedby=/, page + ' missing a control description');
    }
  }
});
