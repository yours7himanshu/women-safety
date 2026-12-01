const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { createAssistant } = require('../dist/ai/assistant');
const { createAssistantRoutes } = require('../dist/ai/assistantRoutes');
const { hasActiveDistress } = require('../dist/ai/distressGuard');
const { loadKnowledge } = require('../dist/ai/knowledge');
const { redactPii } = require('../dist/ai/piiRedactor');
const { createMockProvider, createProvider, passageResponse } = require('../dist/ai/providers');
const { guideResponseSchema } = require('../dist/ai/schema');
const { createAppLogger } = require('../dist/observability/logger');

const knowledge = loadKnowledge();
const mock = createMockProvider();
const question = 'What is Zero FIR?';
const expected = passageResponse(knowledge.retrieve(question).passages[0]);

test('redacts formatted phone numbers, email addresses and multiple coordinate formats', () => {
  const input = 'abc@example.test; +91 (98765) 43210; 022-12345678; 28.6139, 77.2090; ' +
    'latitude: 12.9716 lng=77.5946; -33.8650 151.2094; 28.61°N, 77.20°E; call 181';
  const clean = redactPii(input);
  assert.equal(clean, '[EMAIL]; [PHONE]; [PHONE]; [COORDINATES]; [COORDINATE] [COORDINATE]; ' +
    '[COORDINATES]; [COORDINATES]; call 181');
});

test('direct danger skips retrieval and the provider and sets the emergency action', async () => {
  const events = [];
  const query = createAssistant({
    knowledge: { retrieve() { throw new Error('unexpected retrieval'); } },
    provider: { ...mock, async answer() { throw new Error('unexpected provider call'); } },
    record: (event) => events.push(event),
  });
  for (const text of ['I’m being attacked!', 'Meri jaan khatre mein hai', 'Mujhe abhi bachao']) {
    assert.equal(hasActiveDistress(text), true);
    const result = await query(text);
    assert.equal(guideResponseSchema.safeParse(result).success, true);
    assert.equal(result.action, 'DIAL_112_AND_SOS');
    assert.equal(events.at(-1).outcome, 'emergency');
  }
  assert.equal(hasActiveDistress('How does ERSS work in an emergency?'), false);
});

test('schema, fabricated citation and changed answer fall back to the reviewed passage', async () => {
  for (const output of [
    { answer: expected.answer },
    { ...expected, citations: [{ ...expected.citations[0], source: 'https://example.test' }] },
    { ...expected, answer: 'Your outcome is guaranteed.' },
    { ...expected, extra: true },
  ]) {
    const query = createAssistant({
      knowledge,
      provider: { ...mock, async answer() { return { output }; } },
      record: (event) => assert.equal(event.outcome, 'invalid_output'),
    });
    assert.deepEqual(await query(question), expected);
  }
});

test('deadline aborts a stalled provider and serves a local citation', async () => {
  let providerSignal;
  const query = createAssistant({
    knowledge, timeoutMs: 10,
    provider: { ...mock, answer(_context, signal) {
      providerSignal = signal;
      return new Promise(() => {});
    } },
    record: (event) => assert.equal(event.outcome, 'timeout'),
  });
  assert.deepEqual(await query(question), expected);
  assert.equal(providerSignal.aborted, true);
});

test('OpenAI and Gemini adapters send only curated content and read usage', async () => {
  for (const [name, expectedHost] of [['openai', 'api.openai.com'], ['gemini', 'generativelanguage.googleapis.com']]) {
    const transcript = [];
    const traces = [];
    const env = { ASSISTANT_PROVIDER: name, ASSISTANT_MODEL: 'synthetic-test-model',
      OPENAI_API_KEY: 'fake-key', GEMINI_API_KEY: 'fake-key' };
    const transport = async (url, init) => {
      transcript.push(init.body);
      assert.equal(new URL(url).hostname, expectedHost);
      assert.equal(init.redirect, 'error');
      return Response.json({ choices: [{ message: { content: JSON.stringify(expected) } }],
        usage: { prompt_tokens: 41, completion_tokens: 17 } });
    };
    const query = createAssistant({ knowledge, provider: createProvider(env, transport),
      record: (metrics) => traces.push(metrics) });
    assert.deepEqual(await query(question + ' I am Sample Person, phone 9876543210, email abc@example.test and at 28.6139,77.2090'), expected);
    assert.equal(transcript.length, 1);
    assert.doesNotMatch(transcript[0], /Sample Person|9876543210|abc@example|28\.6139|77\.2090|What is Zero FIR/);
    assert.equal(traces[0].inputTokens, 41);
    assert.equal(traces[0].outputTokens, 17);
  }
});

test('route requires authentication, caps per account and per IP, and logs only counters', async (t) => {
  const logs = [];
  const app = express();
  app.use(express.json());
  app.use('/assistant', createAssistantRoutes({
    env: {}, logger: createAppLogger({ level: 'info', destination: { write: (value) => logs.push(value) } }),
    authenticated(req, res, next) {
      if (!req.get('X-Test-Account')) return res.sendStatus(401);
      req.identity = { sub: req.get('X-Test-Account'), sid: 'test' };
      next();
    },
  }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  if (!server.listening) await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/assistant/query';
  const send = (account, message = question + ' Sample Person abc@example.test') =>
    fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json',
      ...(account ? { 'X-Test-Account': account } : {}) }, body: JSON.stringify({ message }) });
  assert.equal((await send()).status, 401);
  assert.equal((await send('synthetic', 'x'.repeat(801))).status, 422);
  const response = await send('synthetic');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), expected);
  for (let i = 0; i < 6; i++) assert.equal((await send('synthetic')).status, 200);
  assert.equal((await send('synthetic')).status, 429);
  for (let i = 0; i < 20; i++) assert.equal((await send('another-' + i)).status, 200);
  assert.equal((await send('new-account')).status, 429);
  assert.equal(JSON.parse(logs[0]).inputTokens, 0);
  assert.equal(JSON.parse(logs[0]).outcome, 'answered');
  assert.doesNotMatch(logs.join(''), /Sample Person|abc@example|What is Zero FIR|synthetic/);
});
