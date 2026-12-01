const jwt = require('jsonwebtoken');

const accessLifetime = 15 * 60;
const refreshLifetime = 10 * 24 * 60 * 60;

function createTokenCodec(env) {
  const access = env.ACCESS_TOKEN_SECRET?.trim();
  const refresh = env.REFRESH_TOKEN_SECRET?.trim();
  if (!access || !refresh || access === refresh || access.length < 32 || refresh.length < 32) {
    throw new Error('Configure distinct ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET values of at least 32 characters.');
  }

  function codec(secret, audience, expiresIn) {
    const issuer = 'protectherzone-api';
    return {
      sign: (claims) => jwt.sign(claims, secret, { algorithm: 'HS256', issuer, audience, expiresIn }),
      verify: (token) => jwt.verify(token, secret, { algorithms: ['HS256'], issuer, audience }),
    };
  }

  return {
    access: codec(access, 'protectherzone-access', accessLifetime),
    refresh: codec(refresh, 'protectherzone-refresh', refreshLifetime),
  };
}

module.exports = { createTokenCodec, accessLifetime, refreshLifetime };
