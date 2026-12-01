const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { createTokenCodec, refreshLifetime } = require('./src/config/tokenGenerator');
const { createSessionService, Session } = require('./dist/sessions/session');
const { parseCryptoConfig } = require('./dist/security/crypto');
const { createAuthMiddleware } = require('./dist/security/authMiddleware');
const { createAssistantRoutes } = require('./dist/ai/assistantRoutes');
const { createAppLogger } = require('./dist/observability/logger');
const { createMockSmsProvider, createSmtpEmailProvider } = require('./dist/outbox/notificationProvider');
const { Contact, ContactInvitation } = require('./dist/contacts/contactModels');
const { createContactService } = require('./dist/contacts/contactService');
const { createContactRoutes } = require('./dist/contacts/contactRoutes');
const { Incident } = require('./dist/incidents/incidentModels');
const { Delivery, ProviderEvent } = require('./dist/outbox/deliveryModels');
const { createIncidentService } = require('./dist/incidents/incidentService');
const { createIncidentRoutes, createAckPageHandler } = require('./dist/incidents/incidentRoutes');
const { Journey } = require('./dist/journeys/journeyModels');
const { createJourneyService } = require('./dist/journeys/journeyService');
const { createJourneyRoutes } = require('./dist/journeys/journeyRoutes');
const { ShareGrant } = require('./dist/shares/shareModels');
const { createShareService } = require('./dist/shares/shareService');
const { createShareRoutes } = require('./dist/shares/shareRoutes');
const { resolveAppBaseUrl } = require('./dist/worker/deliveryWorker');
const { notFoundMiddleware, createErrorHandler } = require('./src/middlewares/error');
const db = require('./src/db/db');
const User = require('./src/models/user');
const userRoutes = require('./src/routes/userRoutes');
const offerRouter = require('./src/routes/offerRouter');
const createProxyRoutes = require('./src/routes/proxyRoutes');

function createApp(env, deps = {}) {
  const tokens = createTokenCodec(env);
  const crypto = parseCryptoConfig(env);
  const origins = new Set((env.CORS_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean));
  if ([...origins].some((origin) => {
    try {
      const url = new URL(origin);
      return origin !== url.origin || !['http:', 'https:'].includes(url.protocol);
    } catch {
      return true;
    }
  })) throw new Error('CORS_ORIGINS must contain exact HTTP origins.');
  const appBaseUrl = resolveAppBaseUrl(env);
  const logger = deps.logger || createAppLogger({ level: env.LOG_LEVEL });
  const nowProvider = deps.nowProvider || (() => new Date());

  const providers = deps.providers || {
    email: createSmtpEmailProvider(env),
    sms: createMockSmsProvider(),
  };
  const sessions = createSessionService(tokens, refreshLifetime);
  const auth = createAuthMiddleware(sessions);
  const findSenderName = async (ownerId) => {
    const user = await User.findById(ownerId);
    return user?.name || 'ProtectHerZone user';
  };

  const contactService = createContactService({ crypto, providers, appBaseUrl });
  const incidentService = createIncidentService({ crypto, findSenderName });
  const journeyService = createJourneyService({ nowProvider });
  const shareService = createShareService({ crypto, nowProvider });
  const incidentRateLimitMax = Number(env.INCIDENT_RATE_LIMIT_MAX || 60);

  const app = express();
  app.locals.providers = providers;
  app.locals.logger = logger;
  app.locals.services = { contactService, incidentService, journeyService, shareService };

  const proxyHops = Number(env.TRUST_PROXY_HOPS || 0);
  if (!Number.isSafeInteger(proxyHops) || proxyHops < 0) throw new Error('Invalid TRUST_PROXY_HOPS.');
  app.set('trust proxy', proxyHops);
  app.use(helmet());
  app.use((req, res, next) => {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      logger.info({
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      }, 'HTTP request completed');
    });
    next();
  });
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'geolocation=(self)');
    const selfOrigin = req.get('host') ? `${req.protocol}://${req.get('host')}` : '';
    const isSelfAckOrOptOut =
      ['/api/v1/recipient/ack', '/api/v1/contacts/opt-out'].includes(req.path) &&
      req.headers.origin &&
      req.headers.origin === selfOrigin;
    if (req.headers.origin && !origins.has(req.headers.origin) && !isSelfAckOrOptOut) {
      return res.status(403).json({ error: { message: 'Origin forbidden' } });
    }
    next();
  });
  app.use(cors({
    origin: (origin, done) => done(null, Boolean(origin && origins.has(origin))),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Protection', 'Idempotency-Key', 'X-Recipient-Token', 'Authorization'],
  }));

  const requireBrowserCsrf = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (!origins.has(req.headers.origin) || req.get('X-CSRF-Protection') !== '1')) {
      return res.status(403).json({ error: { message: 'Request verification failed' } });
    }
    next();
  };

  app.use(['/api/v1/u/login', '/api/v1/u/register', '/api/v1/u/logout', '/api/v1/u/refresh-token'], requireBrowserCsrf);
  app.use(['/api/v1/contacts', '/api/v1/incidents', '/api/v1/shares', '/api/v1/journeys'], (req, res, next) => {
    if (req.path === '/opt-out') return next();
    return requireBrowserCsrf(req, res, next);
  });

  app.use('/api/v1/assistant', requireBrowserCsrf);

  app.use(express.json({
    limit: '8kb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }));
  app.use(cookieParser());

  app.get('/', (req, res) => res.json({ service: 'protectherzone-api' }));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  const readinessHandler = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await db.ping();
      const now = nowProvider();
      const [queuedCount, dueCount, quarantinedCount, oldestPending, activeJourneys, overdueJourneys] = await Promise.all([
        Delivery.countDocuments({ state: 'Queued' }),
        Delivery.countDocuments({ state: 'Queued', nextAttemptAt: { $lte: now } }),
        Delivery.countDocuments({ state: 'Failed', quarantinedAt: { $ne: null } }),
        Delivery.findOne({ state: 'Queued' }).sort({ createdAt: 1 }).select({ createdAt: 1 }).lean(),
        Journey.countDocuments({ status: 'active' }),
        Journey.countDocuments({ status: 'active', graceDeadlineAt: { $lte: now } }),
      ]);
      const oldestPendingAgeMs = oldestPending?.createdAt
        ? Math.max(0, now.getTime() - new Date(oldestPending.createdAt).getTime())
        : 0;
      res.json({
        status: 'ready',
        database: 'connected',
        outbox: {
          queuedCount,
          dueCount,
          quarantinedCount,
          oldestPendingAgeMs,
        },
        journeys: {
          activeCount: activeJourneys,
          overdueCount: overdueJourneys,
        },
      });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'disconnected' });
    }
  };
  app.get('/ready', readinessHandler);
  app.get('/health/ready', readinessHandler);

  app.get('/ack/:token', createAckPageHandler(incidentService));
  app.use('/api/v1/u', userRoutes(sessions, env.NODE_ENV === 'production'));
  app.use('/api/v1/u', offerRouter);
  app.use('/api/v1/proxy', createProxyRoutes());
  app.use('/api/v1', createContactRoutes({ service: contactService, authenticated: auth.authenticated }));
  app.use('/api/v1', createIncidentRoutes({
    service: incidentService,
    authenticated: auth.authenticated,
    incidentRateLimitMax: Number.isSafeInteger(incidentRateLimitMax) && incidentRateLimitMax > 0 ? incidentRateLimitMax : 60,
  }));
  app.use('/api/v1', createJourneyRoutes({ service: journeyService, authenticated: auth.authenticated }));
  app.use('/api/v1', createShareRoutes({
    service: shareService,
    authenticated: auth.authenticated,
    optionalAuthenticated: auth.optionalAuthenticated,
  }));
  try {
    app.use('/api/v1/assistant', createAssistantRoutes({ env, authenticated: auth.authenticated, logger, knowledgeDirectory: deps.knowledgeDirectory }));
  } catch {
    logger.error('Assistant configuration unavailable.');
    app.post('/api/v1/assistant/query', auth.authenticated, (req, res) =>
      res.status(503).json({ error: { message: 'The guide is temporarily unavailable.' } }));
  }
  app.use(notFoundMiddleware);
  app.use(createErrorHandler(logger));
  return app;
}

async function prepareDatabase(env) {
  await db.connect(env.MONGO_URI);
  await Promise.all([
    User.createIndexes(),
    Session.createIndexes(),
    Contact.createIndexes(),
    ContactInvitation.createIndexes(),
    Incident.createIndexes(),
    Delivery.createIndexes(),
    ProviderEvent.createIndexes(),
    Journey.createIndexes(),
    ShareGrant.createIndexes(),
  ]);
}

async function start(env, deps = {}) {
  const app = createApp(env, deps);
  await prepareDatabase(env);
  return app.listen(env.PORT || 3001);
}

if (require.main === module) {
  require('dotenv').config();
  start(process.env).catch(() => {
    createAppLogger({ level: 'error' }).error(
      'API startup failed. Check required environment configuration, database connectivity and indexes.',
    );
    process.exit(1);
  });
}

module.exports = { createApp, prepareDatabase, start };
