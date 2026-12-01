const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');

const { createApp, start } = require('../index');
const { parseCryptoConfig, signWebhookPayload } = require('../dist/security/crypto');
const { createMockSmsProvider, createSmtpEmailProvider, NotificationDeliveryError } = require('../dist/outbox/notificationProvider');
const { Contact, ContactInvitation } = require('../dist/contacts/contactModels');
const { Incident } = require('../dist/incidents/incidentModels');
const { Delivery } = require('../dist/outbox/deliveryModels');
const { ShareGrant } = require('../dist/shares/shareModels');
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

function startMockSmtpServer() {
  const received = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let current = { from: '', to: [], raw: '' };
    socket.write('220 mock.smtp.test ESMTP\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);

        if (inData) {
          if (line === '.') {
            inData = false;
            received.push({ ...current });
            current = { from: '', to: [], raw: '' };
            socket.write('250 2.0.0 Ok\r\n');
          } else {
            current.raw += line + '\n';
          }
          continue;
        }

        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-mock.smtp.test\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          current.from = line.slice(10).trim();
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          current.to.push(line.slice(8).trim());
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else if (upper === 'NOOP' || upper === 'RSET') {
          socket.write('250 2.0.0 Ok\r\n');
        } else {
          socket.write('502 Command not implemented\r\n');
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        port: address.port,
        received,
        close: () => new Promise((res) => server.close(res)),
      });
    });
  });
}

let mongo;
let smtpServer;
let server;
let base;
let smsProvider;
let emailProvider;
let cryptoConfig;
let virtualNow = null;

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.15' } });
  smtpServer = await startMockSmtpServer();
  const smtpEnv = {
    ...env,
    MONGO_URI: mongo.getUri('sprint2_test'),
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtpServer.port),
    SMTP_SECURE: 'false',
    SMTP_IGNORE_TLS: 'true',
    SMTP_FROM: 'noreply@rehearsal.example.test',
  };
  cryptoConfig = parseCryptoConfig(smtpEnv);
  smsProvider = createMockSmsProvider();
  emailProvider = createSmtpEmailProvider(smtpEnv);

  server = await start(smtpEnv, {
    providers: { email: emailProvider, sms: smsProvider },
    nowProvider: () => virtualNow || new Date(),
  });
  if (!server.listening) await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await emailProvider?.close?.();
  if (server) await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  if (smtpServer) await smtpServer.close();
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

function call(path, { method = 'GET', body, cookies, csrf = true, requestOrigin = origin, headers: extraHeaders = {} } = {}) {
  const headers = { ...(requestOrigin ? { Origin: requestOrigin } : {}), ...extraHeaders };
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
  const userData = await login.json();
  return { id: userData.id, cookies: cookieHeader(login), email };
}

function extractTokenFromText(text, segment) {
  const re = new RegExp(`/${segment}/([A-Za-z0-9_-]+)`);
  const match = re.exec(text);
  return match ? match[1] : null;
}

function createTestWorker(customProviders) {
  return createDeliveryWorker({
    crypto: cryptoConfig,
    providers: customProviders || { email: emailProvider, sms: smsProvider },
    appBaseUrl: origin,
    findSenderName: async (ownerId) => {
      const u = await User.findById(ownerId);
      return u?.name || 'ProtectHerZone user';
    },
    leaseDurationMs: 500,
    maxAttempts: 3,
    baseBackoffMs: 100,
    maxBackoffMs: 400,
  });
}

test('startup rejects missing DATA_ENCRYPTION_KEY, CONTACT_DIGEST_KEY, or PROVIDER_WEBHOOK_SECRET', () => {
  assert.throws(() => createApp({ ...env, DATA_ENCRYPTION_KEY: 'short' }), /DATA_ENCRYPTION_KEY/);
  assert.throws(() => createApp({ ...env, CONTACT_DIGEST_KEY: 'short' }), /CONTACT_DIGEST_KEY/);
  assert.throws(() => createApp({ ...env, PROVIDER_WEBHOOK_SECRET: 'short' }), /PROVIDER_WEBHOOK_SECRET/);
});

test('Track D: encrypted contacts, keyed unique digest, 24h single-use invite expiry, block/opt-out, and cross-owner IDOR', async () => {
  const ownerA = await registerAndLogin('OwnerA');
  const ownerB = await registerAndLogin('OwnerB');

  // Create SMS contact for Owner A using 10-digit Indian format
  const smsBefore = smsProvider.dispatches.length;
  const res1 = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: ownerA.cookies,
    body: { label: 'Sister', channel: 'sms', address: '9876543210' },
  });
  assert.equal(res1.status, 201);
  const body1 = await res1.json();
  assert.equal(body1.contact.status, 'pending');
  assert.equal(body1.contact.maskedAddress, '******3210');

  // Verify address is encrypted + keyed digest stored (no plaintext phone in DB)
  const storedDoc = await Contact.findById(body1.contact.id).lean();
  assert.ok(storedDoc);
  assert.ok(storedDoc.encryptedAddress.startsWith('v1:'));
  assert.equal(storedDoc.encryptedAddress.includes('9876543210'), false);
  assert.match(storedDoc.channelDigest, /^[a-f0-9]{64}$/);

  // Same owner adding equivalent +91 number fails unique ownerId + normalized digest
  const dup = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: ownerA.cookies,
    body: { label: 'Sister Duplicate', channel: 'sms', address: '+91 98765-43210' },
  });
  assert.equal(dup.status, 409);

  // Different owner CAN invite the same number independently
  const ownerBCreate = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: ownerB.cookies,
    body: { label: 'Friend', channel: 'sms', address: '+919876543210' },
  });
  assert.equal(ownerBCreate.status, 201);
  const ownerBContactId = (await ownerBCreate.json()).contact.id;

  // Cross-owner IDOR denial on DELETE and block
  assert.equal((await call(`/api/v1/contacts/${ownerBContactId}`, { method: 'DELETE', cookies: ownerA.cookies })).status, 404);
  assert.equal((await call(`/api/v1/contacts/${ownerBContactId}/block`, { method: 'POST', cookies: ownerA.cookies })).status, 404);

  // Extract Owner A's invite token from dispatched mock SMS
  const inviteSms = smsProvider.dispatches[smsBefore];
  const inviteTokenA = extractTokenFromText(inviteSms.text, 'invite');
  assert.ok(inviteTokenA);

  // Accept invitation (single-use)
  const acceptRes = await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: inviteTokenA },
  });
  assert.equal(acceptRes.status, 200);
  assert.equal((await acceptRes.json()).status, 'verified');

  // Replay of same invitation token fails
  const replayAccept = await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: inviteTokenA },
  });
  assert.equal(replayAccept.status, 400);

  // Expired invitation (past 24h) cannot be accepted
  const expiredCreate = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: ownerA.cookies,
    body: { label: 'Expired Contact', channel: 'sms', address: '+919111111111' },
  });
  assert.equal(expiredCreate.status, 201);
  const expiredContactId = (await expiredCreate.json()).contact.id;
  const expiredToken = extractTokenFromText(smsProvider.dispatches.at(-1).text, 'invite');
  await ContactInvitation.updateOne({ contactId: expiredContactId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  const acceptExpired = await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: expiredToken },
  });
  assert.equal(acceptExpired.status, 400);

  // Blocking an invitation blocks future invitations for that owner+digest
  const smtpBefore = smtpServer.received.length;
  const emailCreate = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: ownerA.cookies,
    body: { label: 'Auntie', channel: 'email', address: 'Auntie.Test@Example.Test' },
  });
  assert.equal(emailCreate.status, 201);
  assert.equal(smtpServer.received.length, smtpBefore + 1);
  const emailInviteToken = extractTokenFromText(smtpServer.received.at(-1).raw, 'invite');
  assert.ok(emailInviteToken);

  const blockInvite = await call('/api/v1/contact-invitations/block', {
    method: 'POST',
    body: { token: emailInviteToken },
  });
  assert.equal(blockInvite.status, 200);
  assert.equal((await blockInvite.json()).status, 'blocked');

  // Re-inviting blocked contact is refused
  const reinviteBlocked = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: ownerA.cookies,
    body: { label: 'Auntie Again', channel: 'email', address: 'auntie.test@example.test' },
  });
  assert.equal(reinviteBlocked.status, 409);

  // Revoke Owner B's pending contact cleanly
  assert.equal((await call(`/api/v1/contacts/${ownerBContactId}`, { method: 'DELETE', cookies: ownerB.cookies })).status, 204);
  const listB = await (await call('/api/v1/contacts', { cookies: ownerB.cookies })).json();
  assert.equal(listB.contacts.length, 0);
});

test('Track E: idempotent double-tap, pending/removed contact rejection, SMTP+SMS delivery, link-preview GET vs POST ack, webhooks', async () => {
  const owner = await registerAndLogin('SosOwner');
  const other = await registerAndLogin('OtherOwner');

  // Add one verified SMS contact, one verified Email contact, and one pending contact
  await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'SMS Buddy', channel: 'sms', address: '+919800000001' },
  });
  const smsInvite = extractTokenFromText(smsProvider.dispatches.at(-1).text, 'invite');
  await call('/api/v1/contact-invitations/accept', { method: 'POST', body: { token: smsInvite } });

  const smtpBeforeInvite = smtpServer.received.length;
  await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Email Buddy', channel: 'email', address: 'buddy@example.test' },
  });
  const emailInvite = extractTokenFromText(smtpServer.received[smtpBeforeInvite].raw, 'invite');
  await call('/api/v1/contact-invitations/accept', { method: 'POST', body: { token: emailInvite } });

  const pendingRes = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Pending Buddy', channel: 'sms', address: '+919800000002' },
  });
  const pendingId = (await pendingRes.json()).contact.id;

  const toDeleteRes = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Removed Buddy', channel: 'sms', address: '+919800000003' },
  });
  const toDeleteId = (await toDeleteRes.json()).contact.id;
  const toDeleteToken = extractTokenFromText(smsProvider.dispatches.at(-1).text, 'invite');
  await call('/api/v1/contact-invitations/accept', { method: 'POST', body: { token: toDeleteToken } });
  await call(`/api/v1/contacts/${toDeleteId}`, { method: 'DELETE', cookies: owner.cookies });

  // Missing Idempotency-Key or client-supplied destination addresses must be rejected
  assert.equal((await call('/api/v1/incidents', { method: 'POST', cookies: owner.cookies, body: {} })).status, 400);
  assert.equal(
    (await call('/api/v1/incidents', {
      method: 'POST',
      cookies: owner.cookies,
      headers: { 'Idempotency-Key': 'bad-dest-key-123' },
      body: { recipients: ['attacker@example.test'] },
    })).status,
    400,
  );

  // Pending or removed contacts explicitly requested must be rejected
  assert.equal(
    (await call('/api/v1/incidents', {
      method: 'POST',
      cookies: owner.cookies,
      headers: { 'Idempotency-Key': 'pending-key-123' },
      body: { contactIds: [pendingId] },
    })).status,
    400,
  );
  assert.equal(
    (await call('/api/v1/incidents', {
      method: 'POST',
      cookies: owner.cookies,
      headers: { 'Idempotency-Key': 'removed-key-123' },
      body: { contactIds: [toDeleteId] },
    })).status,
    400,
  );

  // Concurrent double-tap with same Idempotency-Key creates strictly 1 incident
  const tapKey = 'double-tap-key-001';
  const [tap1, tap2] = await Promise.all([
    call('/api/v1/incidents', { method: 'POST', cookies: owner.cookies, headers: { 'Idempotency-Key': tapKey }, body: {} }),
    call('/api/v1/incidents', { method: 'POST', cookies: owner.cookies, headers: { 'Idempotency-Key': tapKey }, body: {} }),
  ]);
  assert.equal(tap1.status, 202);
  assert.equal(tap2.status, 202);
  const inc1 = await tap1.json();
  const inc2 = await tap2.json();
  assert.equal(inc1.incidentId, inc2.incidentId);
  assert.equal(inc1.recipients.length, 2); // Only the 2 verified contacts, never pending or removed!
  assert.equal(await Incident.countDocuments({ ownerId: owner.id, idempotencyKey: tapKey }), 1);

  // Cross-owner IDOR denial on GET and POST cancel
  assert.equal((await call(`/api/v1/incidents/${inc1.incidentId}`, { cookies: other.cookies })).status, 404);
  assert.equal((await call(`/api/v1/incidents/${inc1.incidentId}/cancel`, { method: 'POST', cookies: other.cookies })).status, 404);

  // Process outbox via standalone worker (dispatches both mock SMS and real SMTP)
  const smsBeforeAlert = smsProvider.dispatches.length;
  const smtpBeforeAlert = smtpServer.received.length;
  const worker = createTestWorker();
  const processed = await worker.processDueDeliveries();
  assert.equal(processed, 2);

  assert.equal(smsProvider.dispatches.length, smsBeforeAlert + 1);
  assert.equal(smtpServer.received.length, smtpBeforeAlert + 1);

  const smsAlertDispatch = smsProvider.dispatches[smsBeforeAlert];
  const emailAlertDispatch = smtpServer.received[smtpBeforeAlert];
  assert.equal(/\d+\.\d{4,}/.test(smsAlertDispatch.text), false); // No coordinates in notification preview!
  assert.equal(/\d+\.\d{4,}/.test(emailAlertDispatch.raw), false);

  const smsAckToken = extractTokenFromText(smsAlertDispatch.text, 'ack');
  const emailAckToken = extractTokenFromText(emailAlertDispatch.raw, 'ack');
  assert.ok(smsAckToken);
  assert.ok(emailAckToken);

  // Verify states are now 'Sent'
  const afterSend = await (await call(`/api/v1/incidents/${inc1.incidentId}`, { cookies: owner.cookies })).json();
  assert.ok(afterSend.recipients.every((r) => r.state === 'Sent'));

  // Link-preview GET /ack/:token and GET /api/v1/recipient/ack/:token MUST NOT acknowledge
  const previewGetHtml = await call(`/ack/${smsAckToken}`, { csrf: false, requestOrigin: '' });
  assert.equal(previewGetHtml.status, 200);
  const previewHtmlText = await previewGetHtml.text();
  assert.match(previewHtmlText, /POST/);
  assert.match(previewHtmlText, /Confirm I saw this check-in/);

  const previewGetJson = await call(`/api/v1/recipient/ack/${smsAckToken}`, { csrf: false, requestOrigin: '' });
  assert.equal(previewGetJson.status, 200);
  assert.equal((await previewGetJson.json()).alreadyAcknowledged, false);

  // Still Sent after GET previews
  const stillSent = await (await call(`/api/v1/incidents/${inc1.incidentId}`, { cookies: owner.cookies })).json();
  assert.ok(stillSent.recipients.every((r) => r.state === 'Sent'));

  // Explicit POST /api/v1/recipient/ack acknowledges SMS recipient
  const ackRes = await call('/api/v1/recipient/ack', {
    method: 'POST',
    body: { token: smsAckToken },
  });
  assert.equal(ackRes.status, 200);
  assert.equal((await ackRes.json()).state, 'Acknowledged');

  // Signed webhook checks: invalid signature & stale timestamp outside replay window rejected
  const smsDeliveryId = smsAlertDispatch.clientReference;
  const emailDelivery = afterSend.recipients.find((r) => r.channel === 'email');

  const invalidSigRes = await call('/api/v1/provider/events', {
    method: 'POST',
    csrf: false,
    requestOrigin: '',
    headers: {
      'X-Provider-Timestamp': String(Math.floor(Date.now() / 1000)),
      'X-Provider-Signature': '0'.repeat(64),
    },
    body: {
      eventId: 'evt-bad-sig',
      providerName: 'mock-sms-india',
      clientReference: smsDeliveryId,
      status: 'delivered',
      occurredAt: new Date().toISOString(),
    },
  });
  assert.equal(invalidSigRes.status, 401);

  const staleTs = Math.floor(Date.now() / 1000) - 900;
  const stalePayload = JSON.stringify({
    eventId: 'evt-stale',
    providerName: 'mock-sms-india',
    clientReference: smsDeliveryId,
    status: 'delivered',
    occurredAt: new Date().toISOString(),
  });
  const staleRes = await call('/api/v1/provider/events', {
    method: 'POST',
    csrf: false,
    requestOrigin: '',
    headers: {
      'X-Provider-Timestamp': String(staleTs),
      'X-Provider-Signature': signWebhookPayload(staleTs, stalePayload, env.PROVIDER_WEBHOOK_SECRET),
    },
    body: stalePayload,
  });
  assert.equal(staleRes.status, 401);

  async function postSignedWebhook(payloadObj) {
    const ts = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify(payloadObj);
    return call('/api/v1/provider/events', {
      method: 'POST',
      csrf: false,
      requestOrigin: '',
      headers: {
        'X-Provider-Timestamp': String(ts),
        'X-Provider-Signature': signWebhookPayload(ts, raw, env.PROVIDER_WEBHOOK_SECRET),
      },
      body: raw,
    });
  }

  // Out-of-order: 'delivered' arrives AFTER SMS recipient already Acknowledged -> preserves Acknowledged + sets deliveredAt!
  const lateDeliveredForAcked = await postSignedWebhook({
    eventId: 'evt-sms-delivered-late',
    providerName: 'mock-sms-india',
    clientReference: smsDeliveryId,
    status: 'delivered',
    occurredAt: new Date().toISOString(),
  });
  assert.equal(lateDeliveredForAcked.status, 200);
  assert.equal((await lateDeliveredForAcked.json()).state, 'Acknowledged');

  // Out-of-order for Email recipient: 'delivered' arrives, then 'sent', then 'failed' -> stays 'Delivered'!
  const emailDelivered = await postSignedWebhook({
    eventId: 'evt-email-delivered',
    providerName: 'smtp-email',
    clientReference: emailDelivery.deliveryId,
    status: 'delivered',
    occurredAt: new Date().toISOString(),
  });
  assert.equal(emailDelivered.status, 200);
  assert.equal((await emailDelivered.json()).state, 'Delivered');

  // Duplicate eventId deduplicated cleanly
  const dupEvent = await postSignedWebhook({
    eventId: 'evt-email-delivered',
    providerName: 'smtp-email',
    clientReference: emailDelivery.deliveryId,
    status: 'delivered',
    occurredAt: new Date().toISOString(),
  });
  assert.equal(dupEvent.status, 200);
  assert.equal((await dupEvent.json()).deduplicated, true);

  // Stale 'sent' and stale 'failed' arrive after 'delivered' -> must NOT regress Delivered!
  const staleSent = await postSignedWebhook({
    eventId: 'evt-email-sent-late',
    providerName: 'smtp-email',
    clientReference: emailDelivery.deliveryId,
    status: 'sent',
    occurredAt: new Date(Date.now() - 5000).toISOString(),
  });
  assert.equal((await staleSent.json()).state, 'Delivered');

  const staleFailed = await postSignedWebhook({
    eventId: 'evt-email-failed-late',
    providerName: 'smtp-email',
    clientReference: emailDelivery.deliveryId,
    status: 'failed',
    reasonCode: 'STALE_BOUNCE',
    occurredAt: new Date(Date.now() - 4000).toISOString(),
  });
  assert.equal((await staleFailed.json()).state, 'Delivered');

  const finalIncident = await (await call(`/api/v1/incidents/${inc1.incidentId}`, { cookies: owner.cookies })).json();
  const smsRow = finalIncident.recipients.find((r) => r.channel === 'sms');
  const emailRow = finalIncident.recipients.find((r) => r.channel === 'email');
  assert.equal(smsRow.state, 'Acknowledged');
  assert.ok(smsRow.deliveredAt);
  assert.ok(smsRow.acknowledgedAt);
  assert.equal(emailRow.state, 'Delivered');
});

test('Track E: worker retries transient failures with backoff, quarantines exhausted jobs, and handles concurrent cancellation race', async () => {
  const owner = await registerAndLogin('WorkerOwner');

  // Add two verified SMS contacts
  await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Contact One', channel: 'sms', address: '+919800000101' },
  });
  await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: extractTokenFromText(smsProvider.dispatches.at(-1).text, 'invite') },
  });

  await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Contact Two', channel: 'sms', address: '+919800000102' },
  });
  await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: extractTokenFromText(smsProvider.dispatches.at(-1).text, 'invite') },
  });

  // 1. Transient retries + quarantine after maxAttempts (3)
  const retryInc = await (await call('/api/v1/incidents', {
    method: 'POST',
    cookies: owner.cookies,
    headers: { 'Idempotency-Key': 'retry-quarantine-key-1' },
    body: {},
  })).json();

  let failCount = 0;
  const alwaysFailTransientSms = {
    name: 'flaky-sms',
    channel: 'sms',
    async send() {
      failCount += 1;
      throw new NotificationDeliveryError('Carrier timeout', 'CARRIER_TIMEOUT', true);
    },
  };
  const flakyWorker = createTestWorker({ email: emailProvider, sms: alwaysFailTransientSms });

  // Attempt 1
  await flakyWorker.processDueDeliveries(2, new Date());
  assert.equal(failCount, 2);
  let retryDocs = await Delivery.find({ incidentId: retryInc.incidentId, kind: 'alert' });
  assert.ok(retryDocs.every((d) => d.state === 'Queued' && d.attempts === 1 && d.nextAttemptAt.getTime() > Date.now() - 500));

  // Attempt 2 & 3 advancing synthetic clock past backoff
  await flakyWorker.processDueDeliveries(2, new Date(Date.now() + 2_000));
  await flakyWorker.processDueDeliveries(2, new Date(Date.now() + 10_000));

  retryDocs = await Delivery.find({ incidentId: retryInc.incidentId, kind: 'alert' });
  assert.equal(failCount, 6);
  assert.ok(retryDocs.every((d) => d.state === 'Failed' && d.quarantinedAt !== null && d.reasonCode === 'EXHAUSTED_RETRIES'));

  // 2. Concurrent cancellation race:
  // Delivery 1 is mid-flight in provider.send() when POST /cancel runs; Delivery 2 is still Queued (not yet picked up).
  const raceInc = await (await call('/api/v1/incidents', {
    method: 'POST',
    cookies: owner.cookies,
    headers: { 'Idempotency-Key': 'concurrent-cancel-race-1' },
    body: {},
  })).json();

  let releaseInFlight;
  let notifyInFlightStarted;
  const inFlightStarted = new Promise((resolve) => { notifyInFlightStarted = resolve; });
  const inFlightGate = new Promise((resolve) => { releaseInFlight = resolve; });

  const raceSmsProvider = {
    name: 'mock-sms-india',
    channel: 'sms',
    sentRefs: [],
    async send(message) {
      this.sentRefs.push(message);
      if (message.kind === 'alert' && this.sentRefs.length === 1) {
        notifyInFlightStarted();
        await inFlightGate;
      }
      return { providerName: 'mock-sms-india', providerMessageId: 'race_' + message.clientReference };
    },
  };

  const raceWorker = createTestWorker({ email: emailProvider, sms: raceSmsProvider });
  // Process strictly 1 delivery so the 2nd stays Queued while the 1st is mid-flight
  const workerPromise = raceWorker.processDueDeliveries(1);
  await inFlightStarted;

  // Cancel happens concurrently while Delivery 1's provider.send is still in flight
  const cancelRes = await call(`/api/v1/incidents/${raceInc.incidentId}/cancel`, {
    method: 'POST',
    cookies: owner.cookies,
  });
  assert.equal(cancelRes.status, 200);

  // Now provider.send for Delivery 1 resolves!
  releaseInFlight();
  await workerPromise;

  // Delivery 2 must stay Cancelled (never sent!); Delivery 1 was actually sent over the wire
  // so it must accurately show Sent AND have a cancellation correction enqueued!
  let raceStatus = await (await call(`/api/v1/incidents/${raceInc.incidentId}`, { cookies: owner.cookies })).json();
  const sentDuringCancel = raceStatus.recipients.filter((r) => r.state === 'Sent');
  const haltedQueued = raceStatus.recipients.filter((r) => r.state === 'Cancelled');
  assert.equal(sentDuringCancel.length, 1);
  assert.equal(haltedQueued.length, 1);
  assert.equal(sentDuringCancel[0].correctionState, 'Queued');

  // Run worker to dispatch the cancellation correction
  await raceWorker.processDueDeliveries(5);
  raceStatus = await (await call(`/api/v1/incidents/${raceInc.incidentId}`, { cookies: owner.cookies })).json();
  const corrected = raceStatus.recipients.find((r) => r.state === 'Sent');
  assert.equal(corrected.correctionState, 'Sent');
  assert.equal(raceSmsProvider.sentRefs.filter((m) => m.kind === 'cancellation').length, 1);

  // 3. Worker lease expiry recovery & permanent failure non-retry
  const leaseInc = await (await call('/api/v1/incidents', {
    method: 'POST',
    cookies: owner.cookies,
    headers: { 'Idempotency-Key': 'lease-expiry-recovery-1' },
    body: {},
  })).json();
  const leaseBase = new Date(Date.now() + 60_000);
  const crashedWorker = createTestWorker();
  const leased1 = await crashedWorker.leaseNextDelivery(leaseBase);
  const leased2 = await crashedWorker.leaseNextDelivery(leaseBase);
  assert.ok(leased1 && leased2);
  // Active leases block immediate re-lease
  assert.equal(await crashedWorker.leaseNextDelivery(new Date(leaseBase.getTime() + 200)), null);
  // Once lease expires (+500ms), recovery worker picks them up and completes delivery
  const recoveryWorker = createTestWorker();
  const recoveredCount = await recoveryWorker.processDueDeliveries(5, new Date(leaseBase.getTime() + 1000));
  assert.equal(recoveredCount, 2);
  const recoveredStatus = await (await call(`/api/v1/incidents/${leaseInc.incidentId}`, { cookies: owner.cookies })).json();
  assert.ok(recoveredStatus.recipients.every((r) => r.state === 'Sent'));

  // Permanent failure must mark Failed immediately with attempts === 1 (no retries)
  const permInc = await (await call('/api/v1/incidents', {
    method: 'POST',
    cookies: owner.cookies,
    headers: { 'Idempotency-Key': 'permanent-failure-1' },
    body: {},
  })).json();
  let permCalls = 0;
  const permFailWorker = createTestWorker({
    email: emailProvider,
    sms: {
      name: 'perm-fail-sms',
      channel: 'sms',
      async send() {
        permCalls += 1;
        throw new NotificationDeliveryError('Recipient number unassigned', 'UNASSIGNED_NUMBER', false);
      },
    },
  });
  await permFailWorker.processDueDeliveries(5);
  assert.equal(permCalls, 2);
  const permDocs = await Delivery.find({ incidentId: permInc.incidentId, kind: 'alert' });
  assert.ok(permDocs.every((d) => d.state === 'Failed' && d.attempts === 1 && d.reasonCode === 'UNASSIGNED_NUMBER'));
});

test('Track F: ShareGrant 15-minute expiry on read, Cache-Control no-store, zero coords, latest-fix-only overwrite, revocation & forwarded link denial', async () => {
  const owner = await registerAndLogin('ShareOwner');
  const stranger = await registerAndLogin('ShareStranger');

  // Create two verified SMS contacts
  const c1Res = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Viewer One', channel: 'sms', address: '+919800000201' },
  });
  const c1Id = (await c1Res.json()).contact.id;
  await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: extractTokenFromText(smsProvider.dispatches.at(-1).text, 'invite') },
  });

  const c2Res = await call('/api/v1/contacts', {
    method: 'POST',
    cookies: owner.cookies,
    body: { label: 'Viewer Two', channel: 'sms', address: '+919800000202' },
  });
  const c2Id = (await c2Res.json()).contact.id;
  await call('/api/v1/contact-invitations/accept', {
    method: 'POST',
    body: { token: extractTokenFromText(smsProvider.dispatches.at(-1).text, 'invite') },
  });

  const smsBefore = smsProvider.dispatches.length;
  const incRes = await call('/api/v1/incidents', {
    method: 'POST',
    cookies: owner.cookies,
    headers: { 'Idempotency-Key': 'share-incident-key-1' },
    body: { contactIds: [c1Id, c2Id] },
  });
  assert.equal(incRes.status, 202);
  const { incidentId } = await incRes.json();

  const worker = createTestWorker();
  await worker.processDueDeliveries(5);

  const dispatches = smsProvider.dispatches.slice(smsBefore);
  const c1Dispatch = dispatches.find((d) => d.to === '+919800000201');
  const c2Dispatch = dispatches.find((d) => d.to === '+919800000202');
  const c1AckToken = extractTokenFromText(c1Dispatch.text, 'ack');
  const c2AckToken = extractTokenFromText(c2Dispatch.text, 'ack');
  assert.ok(c1AckToken && c2AckToken);

  // Create share grant for Contact 1 with zero-valued coordinates (0, 0)
  virtualNow = new Date('2026-12-01T10:00:00.000Z');
  const createShareRes = await call(`/api/v1/incidents/${incidentId}/share`, {
    method: 'POST',
    cookies: owner.cookies,
    body: {
      contactId: c1Id,
      position: { lat: 0, lon: 0, accuracy: 12, capturedAt: '2026-12-01T10:00:00.000Z' },
    },
  });
  assert.equal(createShareRes.status, 201);
  assert.equal(createShareRes.headers.get('cache-control'), 'no-store');
  const share1 = await createShareRes.json();
  assert.equal(share1.position.lat, 0);
  assert.equal(share1.position.lon, 0);

  // Overwrite position with latest fix (no location trail persisted)
  const updatePosRes = await call(`/api/v1/shares/${share1.shareId}/position`, {
    method: 'PUT',
    cookies: owner.cookies,
    body: { lat: 28.6139, lon: 77.209, accuracy: 8, capturedAt: '2026-12-01T10:02:00.000Z' },
  });
  assert.equal(updatePosRes.status, 200);
  assert.equal(updatePosRes.headers.get('cache-control'), 'no-store');
  const updatedShare1 = await updatePosRes.json();
  assert.equal(updatedShare1.position.lat, 28.6139);
  assert.equal(updatedShare1.position.lon, 77.209);

  // Verify DB holds only encryptedPosition (no plaintext coords, no array trail)
  const rawShareDoc = await ShareGrant.findById(share1.shareId).lean();
  assert.ok(rawShareDoc.encryptedPosition.startsWith('v1:'));
  assert.equal(JSON.stringify(rawShareDoc).includes('28.6139'), false);

  // Authorized recipient (Contact 1) reads share
  const recipientRead = await call(`/api/v1/shares/${share1.shareId}`, {
    headers: { 'X-Recipient-Token': c1AckToken },
  });
  assert.equal(recipientRead.status, 200);
  assert.equal(recipientRead.headers.get('cache-control'), 'no-store');
  assert.equal((await recipientRead.json()).position.lat, 28.6139);

  // Forwarded link without credentials -> 401; Contact 2 token -> 404; Stranger user -> 404
  assert.equal((await call(`/api/v1/shares/${share1.shareId}`)).status, 401);
  assert.equal((await call(`/api/v1/shares/${share1.shareId}`, { headers: { 'X-Recipient-Token': c2AckToken } })).status, 404);
  assert.equal((await call(`/api/v1/shares/${share1.shareId}`, { cookies: stranger.cookies })).status, 404);
  assert.equal((await call(`/api/v1/shares/${share1.shareId}`, { method: 'DELETE', cookies: stranger.cookies })).status, 404);

  // Contact cannot initiate or extend share (PUT without owner cookie fails 401)
  assert.equal(
    (await call(`/api/v1/shares/${share1.shareId}/position`, {
      method: 'PUT',
      headers: { 'X-Recipient-Token': c1AckToken },
      body: { lat: 1, lon: 1, accuracy: 5, capturedAt: '2026-12-01T10:03:00.000Z' },
    })).status,
    401,
  );

  // Expiry check enforced on read after 15 minutes even before MongoDB TTL deletes the document
  virtualNow = new Date('2026-12-01T10:15:01.000Z');
  const expiredRead = await call(`/api/v1/shares/${share1.shareId}`, {
    headers: { 'X-Recipient-Token': c1AckToken },
  });
  assert.equal(expiredRead.status, 410);
  assert.ok(await ShareGrant.findById(share1.shareId)); // Document still in DB; read check denied it!

  // Reset clock, create fresh share for Contact 1, then revoke share -> immediate 410 denial + scrubbed position
  virtualNow = new Date('2026-12-01T10:00:00.000Z');
  const share2 = await (await call(`/api/v1/incidents/${incidentId}/share`, {
    method: 'POST',
    cookies: owner.cookies,
    body: {
      contactId: c1Id,
      position: { lat: 19.076, lon: 72.8777, accuracy: 10, capturedAt: '2026-12-01T10:00:00.000Z' },
    },
  })).json();
  assert.equal((await call(`/api/v1/shares/${share2.shareId}`, { headers: { 'X-Recipient-Token': c1AckToken } })).status, 200);
  assert.equal((await call(`/api/v1/shares/${share2.shareId}`, { method: 'DELETE', cookies: owner.cookies })).status, 204);
  assert.equal((await call(`/api/v1/shares/${share2.shareId}`, { headers: { 'X-Recipient-Token': c1AckToken } })).status, 410);
  assert.equal((await call(`/api/v1/shares/${share2.shareId}`, { cookies: owner.cookies })).status, 410);
  assert.equal((await ShareGrant.findById(share2.shareId).lean()).encryptedPosition, null);

  // Removing Contact 2 immediately blocks any active share granted to Contact 2
  const shareC2 = await (await call(`/api/v1/incidents/${incidentId}/share`, {
    method: 'POST',
    cookies: owner.cookies,
    body: { contactId: c2Id },
  })).json();
  assert.equal((await call(`/api/v1/shares/${shareC2.shareId}`, { headers: { 'X-Recipient-Token': c2AckToken } })).status, 200);
  assert.equal((await call(`/api/v1/contacts/${c2Id}`, { method: 'DELETE', cookies: owner.cookies })).status, 204);
  assert.equal((await call(`/api/v1/shares/${shareC2.shareId}`, { headers: { 'X-Recipient-Token': c2AckToken } })).status, 410);

  virtualNow = null;
});
