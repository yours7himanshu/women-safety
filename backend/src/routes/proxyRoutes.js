const express = require('express');
const Joi = require('joi');
const { rateLimit } = require('express-rate-limit');

const coordinates = Joi.object({
  lat: Joi.number().min(-90).max(90).required(),
  lon: Joi.number().min(-180).max(180).required(),
  format: Joi.string().valid('json'),
});

module.exports = function createProxyRoutes() {
  const router = express.Router();
  router.get('/reverse', rateLimit({
    windowMs: 1000, limit: 1, keyGenerator: () => 'public-geocoder',
    message: { error: { message: 'Location lookup busy. Try again shortly.' } },
  }), async (req, res) => {
    const { error, value } = coordinates.validate(req.query);
    if (error) return res.status(400).json({ error: { message: 'Valid coordinates are required' } });
    res.set('Cache-Control', 'no-store');
    try {
      const upstream = new URL('https://nominatim.openstreetmap.org/reverse');
      upstream.search = new URLSearchParams({ format: 'json', lat: value.lat, lon: value.lon });
      const response = await fetch(upstream, {
        headers: { 'User-Agent': 'ProtectHerZone/1.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
        redirect: 'error',
      });
      if (response.ok) return res.json(await response.json());
    } catch {
      // Upstream details can contain the request coordinates.
    }
    res.status(502).json({ error: { message: 'Location lookup unavailable' } });
  });
  return router;
};
