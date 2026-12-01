import express, { type RequestHandler } from 'express';
import { createShareSchema, positionSchema, type createShareService } from './shareService.js';
import { createUserOrIpRateLimit, handleServiceError, routeParam, wrapAsync } from '../security/authMiddleware.js';

type ShareService = ReturnType<typeof createShareService>;

function extractRecipientToken(req: express.Request): string | undefined {
  const headerToken = req.get('X-Recipient-Token')?.trim();
  if (headerToken) return headerToken;
  const auth = req.get('Authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  return undefined;
}

export function createShareRoutes(options: {
  service: ShareService;
  authenticated: RequestHandler;
  optionalAuthenticated: RequestHandler;
}) {
  const { service, authenticated, optionalAuthenticated } = options;
  const router = express.Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('Pragma', 'no-cache');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  const shareLimit = createUserOrIpRateLimit(300, 'Too many share requests. Try again shortly.');

  router.post(
    '/incidents/:id/share',
    authenticated,
    shareLimit,
    wrapAsync(async (req, res) => {
      const { error, value } = createShareSchema.validate(req.body, { convert: false });
      if (error || !value) {
        return res.status(400).json({ error: { message: 'Provide a valid contactId and optional share settings.' } });
      }
      try {
        const share = await service.createShareGrant(req.identity!.sub, routeParam(req, 'id'), value);
        return res.status(201).json(share);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.get(
    '/incidents/:id/shares',
    authenticated,
    wrapAsync(async (req, res) => {
      try {
        const shares = await service.listIncidentShares(req.identity!.sub, routeParam(req, 'id'));
        return res.json({ shares });
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.put(
    '/shares/:id/position',
    authenticated,
    shareLimit,
    wrapAsync(async (req, res) => {
      const { error, value } = positionSchema.validate(req.body, { convert: false });
      if (error || !value) {
        return res.status(400).json({ error: { message: 'Provide valid coordinates, accuracy, and capture time.' } });
      }
      try {
        const updated = await service.updateSharePosition(req.identity!.sub, routeParam(req, 'id'), value);
        return res.json(updated);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.get(
    '/shares/:id',
    optionalAuthenticated,
    shareLimit,
    wrapAsync(async (req, res) => {
      try {
        const share = await service.readShare({
          shareId: routeParam(req, 'id'),
          ownerId: req.identity?.sub,
          recipientToken: extractRecipientToken(req),
        });
        return res.json(share);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.delete(
    '/shares/:id',
    authenticated,
    wrapAsync(async (req, res) => {
      try {
        await service.revokeShare(req.identity!.sub, routeParam(req, 'id'));
        return res.sendStatus(204);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  return router;
}
