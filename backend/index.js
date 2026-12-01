const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { createTokenCodec, refreshLifetime } = require('./src/config/tokenGenerator');
const { createSessionService, Session } = require('./dist/sessions/session');
const { notFoundMiddleware, defaultErrorHandler } = require('./src/middlewares/error');
const db = require('./src/db/db');
const User = require('./src/models/user');
const userRoutes = require('./src/routes/userRoutes');
const offerRouter = require('./src/routes/offerRouter');
const proxyRouter = require('./src/routes/proxyRoutes');

function createApp(env) {
  const tokens = createTokenCodec(env);
  const origins = new Set((env.CORS_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean));
  if ([...origins].some((origin) => {
    try {
      const url = new URL(origin);
      return origin !== url.origin || !['http:', 'https:'].includes(url.protocol);
    } catch {
      return true;
    }
  })) throw new Error('CORS_ORIGINS must contain exact HTTP origins.');

  const app = express();
  const proxyHops = Number(env.TRUST_PROXY_HOPS || 0);
  if (!Number.isSafeInteger(proxyHops) || proxyHops < 0) throw new Error('Invalid TRUST_PROXY_HOPS.');
  app.set('trust proxy', proxyHops);
  app.use(helmet());
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'geolocation=(self)');
    if (req.headers.origin && !origins.has(req.headers.origin)) {
      return res.status(403).json({ error: { message: 'Origin forbidden' } });
    }
    next();
  });
  app.use(cors({
    origin: (origin, done) => done(null, Boolean(origin && origins.has(origin))),
    credentials: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Protection'],
  }));
  app.use(['/api/v1/u/login', '/api/v1/u/register', '/api/v1/u/logout', '/api/v1/u/refresh-token'], (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (!origins.has(req.headers.origin) || req.get('X-CSRF-Protection') !== '1')) {
      return res.status(403).json({ error: { message: 'Request verification failed' } });
    }
    next();
  });
  app.use(express.json({ limit: '8kb' }));
  app.use(cookieParser());

  app.get('/', (req, res) => res.json({ service: 'protectherzone-api' }));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.get('/ready', async (req, res) => {
    try {
      await db.ping();
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  app.use('/api/v1/u', userRoutes(createSessionService(tokens, refreshLifetime), env.NODE_ENV === 'production'));
  app.use('/api/v1/u', offerRouter);
  app.use('/api/v1/proxy', proxyRouter);
  app.use(notFoundMiddleware);
  app.use(defaultErrorHandler);
  return app;
}

async function start(env) {
  const app = createApp(env);
  await db.connect(env.MONGO_URI);
  await Promise.all([User.createIndexes(), Session.createIndexes()]);
  return app.listen(env.PORT || 3001);
}

if (require.main === module) {
  require('dotenv').config();
  start(process.env).catch(() => {
    console.error('API startup failed. Check required environment configuration, database connectivity and indexes.');
    process.exit(1);
  });
}

module.exports = { createApp, start };
