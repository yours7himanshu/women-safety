import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import autocannon from 'autocannon';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
const { start } = require('../index.js');
const { createMockSmsProvider, createSmtpEmailProvider } = require('../dist/outbox/notificationProvider');

const origin = 'https://loadtest.example.test';

function computePercentile(sortedValues, percentile) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.ceil((percentile / 100) * sortedValues.length) - 1);
  return Math.round(sortedValues[idx] * 100) / 100;
}

function runAutocannon(options) {
  return new Promise((resolve, reject) => {
    const responseTimes = [];
    const instance = autocannon(options, (err, result) => {
      if (err) {
        reject(err);
        return;
      }
      responseTimes.sort((a, b) => a - b);
      resolve({
        result,
        exactP95Ms: computePercentile(responseTimes, 95),
      });
    });
    instance.on('response', (_client, _statusCode, _resBytes, responseTime) => {
      responseTimes.push(responseTime);
    });
  });
}

async function main() {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.15' } });
  const env = {
    NODE_ENV: 'production',
    LOG_LEVEL: 'silent',
    PORT: '0',
    MONGO_URI: mongo.getUri('load_test'),
    CORS_ORIGINS: origin,
    APP_BASE_URL: origin,
    INCIDENT_RATE_LIMIT_MAX: '5000',
    ACCESS_TOKEN_SECRET: randomBytes(32).toString('hex'),
    REFRESH_TOKEN_SECRET: randomBytes(32).toString('hex'),
    DATA_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    CONTACT_DIGEST_KEY: randomBytes(32).toString('hex'),
    PROVIDER_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
  };

  const smsProvider = createMockSmsProvider();
  const emailProvider = createSmtpEmailProvider(env);
  const server = await start(env, { providers: { email: emailProvider, sms: smsProvider } });
  if (!server.listening) await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const email = `load-${randomBytes(4).toString('hex')}@example.test`;
    const password = 'RehearsalPassphrase10';

    const reg = await fetch(`${base}/api/v1/u/register`, {
      method: 'POST',
      headers: { Origin: origin, 'X-CSRF-Protection': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Load User', username: 'LoadUser', email, password }),
    });
    if (reg.status !== 201) throw new Error(`Register failed: ${reg.status}`);

    const login = await fetch(`${base}/api/v1/u/login`, {
      method: 'POST',
      headers: { Origin: origin, 'X-CSRF-Protection': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (login.status !== 200) throw new Error(`Login failed: ${login.status}`);
    const cookies = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

    const contactRes = await fetch(`${base}/api/v1/contacts`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-CSRF-Protection': '1',
        Cookie: cookies,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ label: 'Load Contact', channel: 'sms', address: '+919800009999' }),
    });
    if (contactRes.status !== 201) throw new Error(`Contact create failed: ${contactRes.status}`);
    const tokenMatch = /\/invite\/([A-Za-z0-9_-]+)/.exec(smsProvider.dispatches[0].text);
    const inviteToken = tokenMatch?.[1];
    if (!inviteToken) throw new Error('Missing invite token');

    const acceptRes = await fetch(`${base}/api/v1/contact-invitations/accept`, {
      method: 'POST',
      headers: { Origin: origin, 'X-CSRF-Protection': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: inviteToken }),
    });
    if (acceptRes.status !== 200) throw new Error(`Contact accept failed: ${acceptRes.status}`);

    const readyRun = await runAutocannon({
      url: `${base}/health/ready`,
      connections: 100,
      amount: 500,
    });

    const incidentRun = await runAutocannon({
      url: base,
      connections: 100,
      amount: 200,
      requests: [
        {
          method: 'POST',
          path: '/api/v1/incidents',
          headers: {
            Origin: origin,
            'X-CSRF-Protection': '1',
            Cookie: cookies,
            'Content-Type': 'application/json',
          },
          body: '{}',
          setupRequest: (req) => {
            req.headers = {
              ...req.headers,
              'Idempotency-Key': `load-${randomUUID()}`,
            };
            return req;
          },
        },
      ],
    });

    const summary = {
      ready: {
        connections: 100,
        requests2xx: readyRun.result['2xx'],
        non2xx: readyRun.result.non2xx,
        errors: readyRun.result.errors,
        timeouts: readyRun.result.timeouts,
        p50Ms: readyRun.result.latency.p50,
        p95Ms: readyRun.exactP95Ms,
        p97_5Ms: readyRun.result.latency.p97_5,
        p99Ms: readyRun.result.latency.p99,
        meanMs: readyRun.result.latency.mean,
        rps: readyRun.result.requests.mean,
      },
      incidentsPost: {
        connections: 100,
        requests2xx: incidentRun.result['2xx'],
        non2xx: incidentRun.result.non2xx,
        errors: incidentRun.result.errors,
        timeouts: incidentRun.result.timeouts,
        p50Ms: incidentRun.result.latency.p50,
        p95Ms: incidentRun.exactP95Ms,
        p97_5Ms: incidentRun.result.latency.p97_5,
        p99Ms: incidentRun.result.latency.p99,
        meanMs: incidentRun.result.latency.mean,
        rps: incidentRun.result.requests.mean,
      },
    };

    console.log(JSON.stringify(summary, null, 2));

    if (
      readyRun.result.errors > 0 ||
      readyRun.result.timeouts > 0 ||
      readyRun.result.non2xx > 0 ||
      incidentRun.result.errors > 0 ||
      incidentRun.result.timeouts > 0 ||
      incidentRun.result.non2xx > 0
    ) {
      process.exitCode = 1;
    }
  } finally {
    await emailProvider.close?.();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
