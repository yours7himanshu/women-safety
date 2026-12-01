import type { NextFunction, Request, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { isObjectIdOrHexString, type Model } from 'mongoose';

export interface AuthIdentity {
  sid: string;
  sub: string;
}

export interface SessionAuthenticator {
  authenticate(token: unknown): Promise<AuthIdentity | null>;
}

export interface AuthenticatedRequest extends Request {
  identity?: AuthIdentity;
  ownedRecord?: unknown;
  rawBody?: Buffer;
}

export const wrapAsync =
  (fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function routeParam(req: Request, key: string): string {
  const value = req.params[key];
  return Array.isArray(value) ? value[0] || '' : value || '';
}

export class ServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

export function handleServiceError(res: Response, err: unknown): Response {
  if (err instanceof ServiceError) {
    return res.status(err.statusCode).json({ error: { message: err.message, code: err.code } });
  }
  throw err;
}

export function createUserOrIpRateLimit(limit: number, message: string) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    keyGenerator: (req) => {
      const sub = (req as AuthenticatedRequest).identity?.sub;
      return sub ? `user:${sub}` : ipKeyGenerator(req.ip || '127.0.0.1');
    },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { message } },
  });
}

export function createAuthMiddleware(sessions: SessionAuthenticator) {
  const unauthorized = (res: Response) =>
    res.status(401).json({ error: { message: 'Invalid credentials or session' } });

  const authenticated = wrapAsync(async (req, res, next) => {
    const identity = await sessions.authenticate(req.cookies?.access_token);
    if (!identity) return unauthorized(res);
    req.identity = identity;
    next();
  });

  const optionalAuthenticated = wrapAsync(async (req, _res, next) => {
    const identity = await sessions.authenticate(req.cookies?.access_token);
    if (identity) req.identity = identity;
    next();
  });

  return { authenticated, optionalAuthenticated };
}

export function requireOwned<T>(model: Model<T>) {
  return wrapAsync(async (req, res, next) => {
    const id = req.params.id;
    const sub = req.identity?.sub;
    if (!sub || !isObjectIdOrHexString(id)) {
      return res.status(404).json({ error: { message: 'Resource unavailable' } });
    }
    const record = await model.findOne({ _id: id, ownerId: sub });
    if (!record) {
      return res.status(404).json({ error: { message: 'Resource unavailable' } });
    }
    req.ownedRecord = record;
    next();
  });
}
