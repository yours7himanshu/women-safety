const { createAppLogger } = require('../../dist/observability/logger');

const fallbackLogger = createAppLogger();

exports.notFoundMiddleware = (req, res) => {
  res.status(404).json({ error: { message: 'Resource unavailable' } });
};

exports.createErrorHandler = (logger = fallbackLogger) => (err, req, res, next) => {
  if (res.headersSent) return next(new Error('Response interrupted'));
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { message: 'Request body too large' } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { message: 'Invalid JSON request body' } });
  }
  logger.error({ method: req.method, path: req.path, code: err?.code }, 'API request failed.');
  res.status(500).json({ error: { message: 'Internal server error' } });
};

exports.defaultErrorHandler = exports.createErrorHandler();
