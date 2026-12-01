const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { PassThrough } = require('node:stream');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');

const { start } = require('../index');
const { createAppLogger } = require('../dist/observability/logger');
const { parseCryptoConfig } = require('../dist/security/crypto');
const { createMockSmsProvider, createSmtpEmailProvider } = require('../dist/outbox/notificationProvider');
const { Incident } = require('../dist/incidents/incidentModels');
const { Journey } = require('../dist/journeys/journeyModels');
const { createDeliveryWorker } = require('../dist/worker/deliveryWorker');
const User = require('../src/models/user');

const origin = 'https://frontend.example.test';
const env = {
  NODE_ENV: 'production',
  PORT: '0',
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
let smsProvider;
let emailProvider;
let cryptoConfig;
let virtualNow = null;
const logLines = [];

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.15' } });
  const runEnv = { ...env, MONGO_URI: mongo.getUri('sprint3_test') };
  cryptoConfig = parseCryptoConfig(runEnv);
  smsProvider = createMockSmsProvider();
  emailProvider = createSmtpEmailProvider(runEnv);

  const logStream = new PassThrough();
  logStream.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      if (line.trim()) logLines.push(line.trim());
    }
  });
  const logger = createAppLogger({ level: 'info', destination: logStream });

  server = await start(runEnv, {
    providers: { email: emailProvider, sms: smsProvider },
    logger,
    nowProvider: () => virtualNow || new Date(),
  });
  if (!server.listening) await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await emailProvider?.close?.();
  if (server) await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

function call(path, { method = 'GET', body, cookies, csrf = true, requestOrigin = origin, headers: extra = {} } = {}) {
  const headers = { ...(requestOrigin ? { Origin: requestOrigin } : {}), ...extra };
  if (csrf) headers['X-CSRF-Protection'] = '1';
  if (cookies) headers.Cookie = cookies;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const cookieHeader = (response) => response.headers.getSetCookie().map((v) => v.split(';')[0]).join('; ');
const password = 'RehearsalPassphrase10';

async function registerAndLogin(label) {
  const email = `${label.toLowerCase()}-${randomBytes(4).toString('hex')}@example.test`;
  const reg = await call('/api/v1/u/register', {
    method: 'POST',
    body: { name: label, username: label, email, password },
  });
  assert.equal(reg.status, 201);
  const login = await call('/api/v1/u/login', {
    method: 'POST',
    body: { email, password, deviceLabel: label },
  });
  assert.equal(login.status, 200);
  const data = await login.json();
  return { id: data.id, cookies: cookieHeader(login), email };
}

function extractToken(text, segment) {
  const match = new RegExp(`/${segment}/([A-Za-z0-9_-]+)`).exec(text);
  return match ? match[1] : null;
}

function createWorker() {
  return createDeliveryWorker({
    crypto: cryptoConfig,
    providers: { email: emailProvider, sms: smsProvider },
    appBaseUrl: origin,
    findSenderName: async (ownerId) => {
      const u = await User.findById(ownerId);
      return u?.name || 'ProtectHerZone user';
    },
    leaseDurationMs: 500,
  });
}

test('Track G: journey lifecycle (create UTC dueAt, check-in, extend, cancel, IDOR) and locked-tab/overdue escalation', async () => {
  const owner = await registerAndLogin('JourneyOwner');
  const other = await registerAndLogin('JourneyPeer');

  // Setup verified SMS contact
  await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Journey Buddy', channel: 'sms', address: '+919800001001' },
  });
  const inviteToken = extractToken(smsProvider.dispatches.at(-1).text, 'invite');
  await call('/api/v1/contact-invitations/accept', { method: 'POST', body: { token: inviteToken } });

  // Reject client-supplied destination addresses
  assert.equal(
    (await call('/api/v1/journeys', {
      method: 'POST',
      cookies: owner.cookies,
      body: { recipients: ['attacker@example.test'], durationMinutes: 10 },
    })).status,
    400,
  );

  // 1. Check-in flow prevents escalation
  virtualNow = new Date('2026-12-01T12:00:00.000Z');
  const j1Res = await call('/api/v1/journeys', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Campus walk', durationMinutes: 10, gracePeriodSeconds: 60 },
  });
  assert.equal(j1Res.status, 201);
  const j1 = await j1Res.json();
  assert.equal(j1.dueAt, '2026-12-01T12:10:00.000Z');
  assert.equal(j1.graceDeadlineAt, '2026-12-01T12:11:00.000Z');
  assert.ok(j1.escalationKey.startsWith('journey-'));

  // Cross-owner IDOR denial
  assert.equal((await call(`/api/v1/journeys/${j1.journeyId}`, { cookies: other.cookies })).status, 404);
  assert.equal((await call(`/api/v1/journeys/${j1.journeyId}/check-in`, { method: 'POST', cookies: other.cookies })).status, 404);
  assert.equal((await call(`/api/v1/journeys/${j1.journeyId}/extend`, { method: 'POST', cookies: other.cookies, body: { extraMinutes: 10 } })).status, 404);
  assert.equal((await call(`/api/v1/journeys/${j1.journeyId}/cancel`, { method: 'POST', cookies: other.cookies })).status, 404);

  // Extend j1 by 15 minutes
  const extended = await (await call(`/api/v1/journeys/${j1.journeyId}/extend`, {
    method: 'POST',
    cookies: owner.cookies,
    body: { extraMinutes: 15 },
  })).json();
  assert.equal(extended.dueAt, '2026-12-01T12:25:00.000Z');
  assert.equal(extended.graceDeadlineAt, '2026-12-01T12:26:00.000Z');

  // Check in safely
  const checkedIn = await (await call(`/api/v1/journeys/${j1.journeyId}/check-in`, {
    method: 'POST',
    cookies: owner.cookies,
  })).json();
  assert.equal(checkedIn.status, 'checked_in');
  assert.equal((await call(`/api/v1/journeys/${j1.journeyId}/extend`, {
    method: 'POST',
    cookies: owner.cookies,
    body: { extraMinutes: 5 },
  })).status, 409);

  // 2. Cancelled journey does not escalate
  const j2 = await (await call('/api/v1/journeys', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Cancelled trip', durationMinutes: 5, gracePeriodSeconds: 30 },
  })).json();
  const cancelled = await (await call(`/api/v1/journeys/${j2.journeyId}/cancel`, {
    method: 'POST',
    cookies: owner.cookies,
  })).json();
  assert.equal(cancelled.status, 'cancelled');

  // 3. Overdue journey (simulating closed/locked browser tab or offline device) escalates exactly once after grace deadline
  const j3 = await (await call('/api/v1/journeys', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Late bus home', durationMinutes: 5, gracePeriodSeconds: 120 },
  })).json();
  assert.equal(j3.dueAt, '2026-12-01T12:05:00.000Z');
  assert.equal(j3.graceDeadlineAt, '2026-12-01T12:07:00.000Z');

  const worker = createWorker();
  // During grace period (12:06:00) -> 0 escalations
  assert.equal(await worker.processOverdueJourneys(10, new Date('2026-12-01T12:06:00.000Z')), 0);
  // Past grace deadline (12:07:05) -> escalates once into Incident + Outbox Delivery
  const smsBefore = smsProvider.dispatches.length;
  assert.equal(await worker.processOverdueJourneys(10, new Date('2026-12-01T12:07:05.000Z')), 1);
  // Subsequent worker pass does not escalate again
  assert.equal(await worker.processOverdueJourneys(10, new Date('2026-12-01T12:08:00.000Z')), 0);
  assert.equal(await Incident.countDocuments({ ownerId: owner.id, idempotencyKey: j3.escalationKey }), 1);

  const escalatedJourney = await (await call(`/api/v1/journeys/${j3.journeyId}`, { cookies: owner.cookies })).json();
  assert.equal(escalatedJourney.status, 'escalated');
  assert.ok(escalatedJourney.linkedIncidentId);

  // Worker dispatches the escalated alert via outbox
  assert.equal(await worker.processDueDeliveries(10, new Date('2026-12-01T12:07:06.000Z')), 1);
  assert.equal(smsProvider.dispatches.length, smsBefore + 1);
  assert.match(smsProvider.dispatches.at(-1).text, /\/ack\//);
  assert.equal(await Journey.countDocuments({ ownerId: owner.id, status: 'escalated' }), 1);

  virtualNow = null;
});

test('Track H: Pino structured JSON logging redacts auth headers, cookies, tokens, emails, and coordinates, and /health/ready reports queue depth', async () => {
  const owner = await registerAndLogin('ObsOwner');
  await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Obs Contact', channel: 'sms', address: '+919800001002' },
  });
  await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: extractToken(smsProvider.dispatches.at(-1).text, 'invite') },
  });

  // Create an un-dispatched incident so /health/ready sees queuedCount >= 1
  const incRes = await call('/api/v1/incidents', {
    method: 'POST',
    cookies: owner.cookies,
    headers: { 'Idempotency-Key': 'obs-queue-depth-key-1' },
    body: {},
  });
  assert.equal(incRes.status, 202);

  // Query /health/ready
  const readyRes = await call('/health/ready', {
    headers: {
      Authorization: 'Bearer super-secret-jwt-value',
      'X-Recipient-Token': 'super-secret-recipient-token',
    },
  });
  assert.equal(readyRes.status, 200);
  assert.equal(readyRes.headers.get('cache-control'), 'no-store');
  const readyJson = await readyRes.json();
  assert.equal(readyJson.status, 'ready');
  assert.equal(readyJson.database, 'connected');
  assert.ok(readyJson.outbox.queuedCount >= 1);
  assert.ok(readyJson.outbox.dueCount >= 1);
  assert.equal(typeof readyJson.outbox.oldestPendingAgeMs, 'number');
  assert.equal(typeof readyJson.journeys.activeCount, 'number');

  // Verify Pino redaction on synthetic sensitive log fields & request metadata
  const captured = [];
  const sink = new PassThrough();
  sink.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      if (line.trim()) captured.push(line.trim());
    }
  });
  const testLogger = createAppLogger({ level: 'info', destination: sink });
  testLogger.info(
    {
      req: {
        headers: {
          authorization: 'Bearer secret-auth-header',
          cookie: 'access_token=secret-cookie-token',
          'x-recipient-token': 'secret-rec-tok',
        },
      },
      email: 'sensitive-user@example.test',
      token: 'secret-token-value',
      lat: 28.6139,
      lon: 77.209,
      nested: {
        coords: { lat: 19.076, lon: 72.8777 },
        email: 'nested@example.test',
      },
    },
    'Audit test for sensitive-user@example.test?lat=28.6139&lon=77.2090 with Bearer mysecret',
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  const combined = [...logLines, ...captured].join('\n');
  assert.ok(captured.length >= 1);
  const parsed = JSON.parse(captured[0]);
  assert.equal(parsed.req.headers.authorization, '[REDACTED]');
  assert.equal(parsed.req.headers.cookie, '[REDACTED]');
  assert.equal(parsed.req.headers['x-recipient-token'], '[REDACTED]');
  assert.equal(parsed.email, '[REDACTED]');
  assert.equal(parsed.token, '[REDACTED]');
  assert.equal(parsed.lat, '[REDACTED]');
  assert.equal(parsed.lon, '[REDACTED]');
  assert.equal(parsed.nested.coords, '[REDACTED]');
  assert.equal(parsed.nested.email, '[REDACTED]');
  assert.equal(parsed.msg.includes('sensitive-user@example.test'), false);
  assert.equal(parsed.msg.includes('mysecret'), false);
  assert.equal(parsed.msg.includes('28.6139'), false);

  for (const forbidden of [
    'super-secret-jwt-value',
    'super-secret-recipient-token',
    'secret-auth-header',
    'secret-cookie-token',
    'sensitive-user@example.test',
    'nested@example.test',
    '28.6139',
    '77.209',
  ]) {
    assert.equal(combined.includes(forbidden), false, `Found unredacted secret/PII in logs: ${forbidden}`);
  }
});
