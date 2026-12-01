const express = require('express');
const bcrypt = require('bcryptjs');
const { ipKeyGenerator, rateLimit } = require('express-rate-limit');
const User = require('../models/user');
const { Session } = require('../../dist/sessions/session');
const { accessLifetime, refreshLifetime } = require('../config/tokenGenerator');
const { authSchemaRegister, authSchemaLogin } = require('../utils/validation_schema');
const requireOwnedRecord = require('../middlewares/owner');

// Bcrypt cost 10 for a public dummy string, used only to equalize unknown-user checks.
const dummyHash = '$2b$10$0Xs0NSo4mTOaQpgYemnO5eUarf6Y13yPsIKO07/AZs/ER8NZqk/xS';
const profile = ({ id, name, username }) => ({ id, name, username });
const unauthorized = (res) => res.status(401).json({ error: { message: 'Invalid credentials or session' } });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = function userRoutes(sessions, secure) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  const clientIpKey = (req) => ipKeyGenerator(req.ip || '127.0.0.1');
  const emailKey = (req) => (req.body && typeof req.body === 'object' && typeof req.body.email === 'string'
    ? req.body.email.trim().toLowerCase()
    : '');
  const accountKey = (req) => `${clientIpKey(req)}:${emailKey(req)}`;
  const limiter = ({ limit, keyGenerator = clientIpKey, skipSuccessfulRequests = false }) => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    keyGenerator,
    skipSuccessfulRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { message: 'Too many requests. Try again later.' } },
  });
  const registerAccountLimit = limiter({ limit: 15, keyGenerator: accountKey });
  const registerIpLimit = limiter({ limit: 120 });
  const loginAccountLimit = limiter({ limit: 15, keyGenerator: accountKey, skipSuccessfulRequests: true });
  const loginIpLimit = limiter({ limit: 120 });
  const sessionLimit = limiter({ limit: 300 });

  function setCookies(res, pair) {
    res.cookie('access_token', pair.access, { ...options, maxAge: accessLifetime * 1000 });
    res.cookie('refresh_token', pair.refresh, { ...options, maxAge: refreshLifetime * 1000 });
  }

  const authenticated = wrap(async (req, res, next) => {
    req.identity = await sessions.authenticate(req.cookies.access_token);
    if (!req.identity) return unauthorized(res);
    next();
  });

  router.post('/register', registerAccountLimit, registerIpLimit, wrap(async (req, res) => {
    const { error, value } = authSchemaRegister.validate(req.body);
    if (error || !value) return res.status(422).json({ error: { message: 'Check the registration fields and use a password of at least 10 characters (up to 72 UTF-8 bytes).' } });
    try {
      const user = await User.create({ ...value, password: await bcrypt.hash(value.password, 10) });
      return res.status(201).json(profile(user));
    } catch (error) {
      if (error.code !== 11000) throw error;
      return res.status(409).json({ error: { message: 'Registration could not be completed.' } });
    }
  }));

  router.post('/login', loginAccountLimit, loginIpLimit, wrap(async (req, res) => {
    const { error, value } = authSchemaLogin.validate(req.body);
    if (error || !value) return unauthorized(res);
    const user = await User.findOne({ email: value.email }).select('+password');
    const valid = await bcrypt.compare(value.password, user?.password ?? dummyHash);
    if (!user || !valid) return unauthorized(res);
    await sessions.logout(req.cookies.access_token, req.cookies.refresh_token);
    setCookies(res, await sessions.create(user.id, value.deviceLabel));
    res.json(profile(user));
  }));

  router.post('/refresh-token', sessionLimit, wrap(async (req, res) => {
    const pair = await sessions.rotate(req.cookies.refresh_token);
    if (!pair) return unauthorized(res);
    setCookies(res, pair);
    res.sendStatus(204);
  }));

  router.delete('/logout', sessionLimit, wrap(async (req, res) => {
    await sessions.logout(req.cookies.access_token, req.cookies.refresh_token);
    res.clearCookie('access_token', options);
    res.clearCookie('refresh_token', options);
    res.sendStatus(204);
  }));

  router.get('/session', authenticated, wrap(async (req, res) => {
    const user = await User.findById(req.identity.sub);
    return user ? res.json({ ...profile(user), sessionId: req.identity.sid }) : unauthorized(res);
  }));

  router.get('/protected', authenticated, (req, res) => res.json({ userId: req.identity.sub }));

  router.get('/sessions/:id', authenticated, requireOwnedRecord(Session), (req, res) => {
    const { id, deviceLabel, expiresAt, revokedAt } = req.ownedRecord;
    res.json({ id, deviceLabel, expiresAt, revokedAt });
  });

  return router;
};
