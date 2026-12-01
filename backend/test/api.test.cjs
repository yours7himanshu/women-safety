const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
const { createApp, start } = require('../index');
const { Session } = require('../dist/sessions/session');
const User = require('../src/models/user');

const origin = 'https://frontend.example.test';
const env = {
  NODE_ENV: 'production',
  PORT: 0,
  CORS_ORIGINS: origin,
  APP_BASE_URL: origin,
  ACCESS_TOKEN_SECRET: randomBytes(32).toString('hex'),
  REFRESH_TOKEN_SECRET: randomBytes(32).toString('hex'),
  DATA_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  CONTACT_DIGEST_KEY: randomBytes(32).toString('hex'),
  PROVIDER_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
};

let mongo;
let server;
let base;

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.15' } });
  server = await start({ ...env, MONGO_URI: mongo.getUri('sprint1_test'), PORT: '0' });
  if (!server.listening) await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

function call(path, { method = 'GET', body, cookies, csrf = true, requestOrigin = origin } = {}) {
  const headers = { Origin: requestOrigin };
  if (csrf) headers['X-CSRF-Protection'] = '1';
  if (cookies) headers.Cookie = cookies;
  if (body) headers['Content-Type'] = 'application/json';
  return fetch(base + path, {
    method, headers, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const auth = (route, options) => call('/api/v1/u/' + route, options);
const post = (route, body, extra) => auth(route, { method: 'POST', body, ...extra });
const cookieHeader = (response) => response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
const password = 'RehearsalPassphrase10';

async function register(label) {
  const email = label.toLowerCase() + '@example.test';
  const response = await post('register', { name: label, username: label, email: email.toUpperCase(), password });
  assert.equal(response.status, 201);
  return { email, password, deviceLabel: label };
}

async function login(credentials) {
  const response = await post('login', credentials);
  assert.equal(response.status, 200);
  return response;
}

test('startup rejects absent or identical secrets', () => {
  assert.throws(() => createApp({}), /distinct ACCESS_TOKEN_SECRET/);
  assert.throws(() => createApp({ ...env, REFRESH_TOKEN_SECRET: env.ACCESS_TOKEN_SECRET }), /distinct ACCESS_TOKEN_SECRET/);
});

test('retired routes return 404 and browser writes require an allowed origin and CSRF header', async () => {
  for (const route of ['/send-email', '/patient', '/api/v1/u/patient']) {
    assert.equal((await call(route, { method: 'POST', csrf: false })).status, 404);
  }
  assert.equal((await post('login', {}, { csrf: false })).status, 403);
  assert.equal((await post('login', {}, { requestOrigin: 'https://foreign.example.test' })).status, 403);
  assert.equal((await post('login', '{')).status, 400);
  assert.equal((await post('login', { oversized: 'x'.repeat(9000) })).status, 413);
  const ready = await call('/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get('x-content-type-options'), 'nosniff');
});

test('normalizes unique emails, enforces registration password floor and returns uniform login failures', async () => {
  const credentials = await register('Normalization');
  const account = await User.findOne({ email: credentials.email });
  assert.ok(account);
  assert.equal((await post('register', { name: 'Other', username: 'Other', email: credentials.email.toUpperCase(), password })).status, 409);
  assert.equal((await post('register', { name: 'Other', username: 'Other', email: 'other@example.test', password: 'too-short' })).status, 422);
  const wrong = await post('login', { ...credentials, password: 'wrong-password' });
  const missing = await post('login', { ...credentials, email: 'missing@example.test' });
  assert.equal(wrong.status, 401);
  assert.equal(missing.status, 401);
  assert.deepEqual(await wrong.json(), await missing.json());
});

test('rotates refresh cookies, revokes a reused family and persists logout across requests', async () => {
  const credentials = await register('Rotation');
  const response = await login(credentials);
  assert.deepEqual(Object.keys(await response.json()).sort(), ['id', 'name', 'username']);
  assert.equal(response.headers.getSetCookie().length, 2);
  for (const value of response.headers.getSetCookie()) assert.match(value, /; HttpOnly; Secure; SameSite=Lax/i);
  const original = cookieHeader(response);
  const info = await auth('session', { cookies: original });
  assert.equal(info.status, 200);
  const { sessionId } = await info.json();
  const initial = await Session.findById(sessionId);
  assert.equal(initial.deviceLabel, 'Rotation');
  assert.match(initial.refreshHash, /^[a-f0-9]{64}$/);

  const rotated = await post('refresh-token', undefined, { cookies: original });
  assert.equal(rotated.status, 204);
  const current = cookieHeader(rotated);
  assert.notEqual(current, original);
  assert.notEqual((await Session.findById(sessionId)).refreshHash, initial.refreshHash);
  assert.equal((await post('refresh-token', undefined, { cookies: original })).status, 401);
  assert.ok((await Session.findById(sessionId)).revokedAt);
  assert.equal((await auth('session', { cookies: current })).status, 401);
  assert.equal((await post('refresh-token', undefined, { cookies: current })).status, 401);

  const fresh = cookieHeader(await login(credentials));
  assert.equal((await auth('logout', { method: 'DELETE', cookies: fresh, csrf: false })).status, 403);
  const logout = await auth('logout', { method: 'DELETE', cookies: fresh });
  assert.equal(logout.status, 204);
  assert.equal(logout.headers.getSetCookie().length, 2);
  assert.equal((await auth('session', { cookies: fresh })).status, 401);
  assert.equal((await post('refresh-token', undefined, { cookies: fresh })).status, 401);
});

test('owner middleware scopes real session reads to the authenticated account', async () => {
  const owner = cookieHeader(await login(await register('OwnSession')));
  const peer = cookieHeader(await login(await register('OtherSession')));
  const { sessionId } = await (await auth('session', { cookies: owner })).json();
  const route = 'sessions/' + sessionId;
  assert.equal((await auth(route, { cookies: owner })).status, 200);
  assert.equal((await auth(route, { cookies: peer })).status, 404);
  assert.equal((await auth(route)).status, 401);
});

test('100 overlapping requests share a ready database pool', async () => {
  const responses = await Promise.all(Array.from({ length: 100 }, () => call('/ready')));
  assert.ok(responses.every((response) => response.status === 200));
  await Promise.all(responses.map((response) => response.json()));
});

test('guide uses the real session and CSRF boundary and invalid provider config leaves incidents available', async (t) => {
  const route = '/api/v1/assistant/query';
  const options = { method: 'POST', body: { message: 'I am in immediate danger' } };
  assert.equal((await call(route, options)).status, 401);
  const cookies = cookieHeader(await login(await register('GuideSession')));
  assert.equal((await call(route, { ...options, cookies, csrf: false })).status, 403);
  const response = await call(route, { ...options, cookies });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).action, 'DIAL_112_AND_SOS');

  const isolated = createApp({ ...env, ASSISTANT_PROVIDER: 'openai', LOG_LEVEL: 'silent' }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => isolated.close(resolve)));
  if (!isolated.listening) await once(isolated, 'listening');
  const isolatedBase = 'http://127.0.0.1:' + isolated.address().port;
  const headers = { Cookie: cookies, Origin: origin, 'X-CSRF-Protection': '1', 'Content-Type': 'application/json' };
  assert.equal((await fetch(isolatedBase + route, {
    method: 'POST', headers, body: JSON.stringify(options.body),
  })).status, 503);
  assert.equal((await fetch(isolatedBase + '/api/v1/incidents', { headers })).status, 200);
});

test('auth mutation rate limiter rejects repeated attempts', async () => {
  let response;
  for (let i = 0; i < 16; i += 1) response = await post('login', {});
  assert.equal(response.status, 429);
});

test('auth rate limiter isolates accounts behind a shared proxy IP', async () => {
  let locked;
  for (let i = 0; i < 16; i += 1) {
    locked = await post('login', { email: 'proxy-target@example.test', password: 'wrong-password' });
  }
  assert.equal(locked.status, 429);

  const credentials = await register('SharedProxyPeer');
  const peerLogin = await login(credentials);
  assert.equal(peerLogin.status, 200);
});
