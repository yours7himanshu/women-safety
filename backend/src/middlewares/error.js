exports.notFoundMiddleware = (req, res) => {
  res.status(404).json({ error: { message: 'Resource unavailable' } });
};

exports.defaultErrorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(new Error('Response interrupted'));
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { message: 'Request body too large' } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { message: 'Invalid JSON request body' } });
  }
  console.error('API request failed.');
  res.status(500).json({ error: { message: 'Internal server error' } });
};
