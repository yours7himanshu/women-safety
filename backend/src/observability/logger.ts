import pino, { type DestinationStream, type Logger } from 'pino';

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._-]+/gi;
const QUERY_PATTERN = /\?[^\s"']+/g;

export function sanitizeLogMessage(input: string): string {
  return input
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(QUERY_PATTERN, '?[REDACTED]');
}

export const REDACT_PATHS = [
  'authorization',
  'cookie',
  'cookies',
  'setCookie',
  'token',
  'accessToken',
  'refreshToken',
  'ackToken',
  'inviteToken',
  'optOutToken',
  'viewerToken',
  'password',
  'email',
  'to',
  'address',
  'lat',
  'lon',
  'latitude',
  'longitude',
  'coords',
  'position',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'req.headers["x-recipient-token"]',
  'req.headers["x-provider-signature"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'headers["x-recipient-token"]',
  'headers["x-provider-signature"]',
  '*.authorization',
  '*.cookie',
  '*.cookies',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.ackToken',
  '*.inviteToken',
  '*.optOutToken',
  '*.password',
  '*.email',
  '*.to',
  '*.address',
  '*.lat',
  '*.lon',
  '*.latitude',
  '*.longitude',
  '*.coords',
  '*.position',
];

export type AppLogger = Logger;

export function createAppLogger(options: {
  level?: string;
  destination?: DestinationStream;
} = {}): AppLogger {
  const level = options.level || process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info');

  const pinoOptions: pino.LoggerOptions = {
    level,
    base: { service: 'protectherzone-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    hooks: {
      logMethod(args, method) {
        if (args.length > 0 && typeof args[args.length - 1] === 'string') {
          args[args.length - 1] = sanitizeLogMessage(args[args.length - 1] as string);
        }
        return method.apply(this, args);
      },
    },
  };

  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}
