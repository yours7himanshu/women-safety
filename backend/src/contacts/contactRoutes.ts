import express, { type RequestHandler } from 'express';
import {
  createContactBodySchema,
  tokenBodySchema,
  type createContactService,
} from './contactService.js';
import { createUserOrIpRateLimit, handleServiceError, routeParam, wrapAsync } from '../security/authMiddleware.js';

type ContactService = ReturnType<typeof createContactService>;

export function createContactRoutes(options: {
  service: ContactService;
  authenticated: RequestHandler;
}) {
  const { service, authenticated } = options;
  const router = express.Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const contactWriteLimit = createUserOrIpRateLimit(60, 'Too many contact requests. Try again later.');
  const publicTokenLimit = createUserOrIpRateLimit(60, 'Too many requests. Try again later.');

  router.get(
    '/contacts',
    authenticated,
    wrapAsync(async (req, res) => {
      const contacts = await service.listContacts(req.identity!.sub);
      res.json({ contacts });
    }),
  );

  router.post(
    '/contacts',
    authenticated,
    contactWriteLimit,
    wrapAsync(async (req, res) => {
      const { error, value } = createContactBodySchema.validate(req.body, { convert: false });
      if (error || !value) {
        return res.status(400).json({ error: { message: 'Provide a valid contact label, channel, and address.' } });
      }
      try {
        const created = await service.createContact(req.identity!.sub, value);
        return res.status(201).json(created);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.delete(
    '/contacts/:id',
    authenticated,
    wrapAsync(async (req, res) => {
      try {
        await service.revokeContact(req.identity!.sub, routeParam(req, 'id'));
        return res.sendStatus(204);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/contacts/:id/block',
    authenticated,
    wrapAsync(async (req, res) => {
      try {
        const contact = await service.blockContactByOwner(req.identity!.sub, routeParam(req, 'id'));
        return res.json({ contact });
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.get(
    '/contact-invitations/:token',
    publicTokenLimit,
    wrapAsync(async (req, res) => {
      const token = routeParam(req, 'token');
      if (!token || token.length < 16 || token.length > 256) {
        return res.status(400).json({ error: { message: 'Invalid invitation token.' } });
      }
      const status = await service.inspectInvitation(token);
      return res.json(status);
    }),
  );

  router.post(
    '/contact-invitations/accept',
    publicTokenLimit,
    wrapAsync(async (req, res) => {
      const { error, value } = tokenBodySchema.validate(req.body, { convert: false });
      if (error || !value) {
        return res.status(400).json({ error: { message: 'Invitation token is required.' } });
      }
      try {
        const accepted = await service.acceptInvitation(value.token);
        return res.json(accepted);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/contact-invitations/block',
    publicTokenLimit,
    wrapAsync(async (req, res) => {
      const { error, value } = tokenBodySchema.validate(req.body, { convert: false });
      if (error || !value) {
        return res.status(400).json({ error: { message: 'Invitation token is required.' } });
      }
      try {
        const blocked = await service.blockInvitation(value.token);
        return res.json(blocked);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/contacts/opt-out',
    publicTokenLimit,
    express.urlencoded({ extended: false, limit: '2kb' }),
    wrapAsync(async (req, res) => {
      const { error, value } = tokenBodySchema.validate(req.body, { convert: false });
      if (error || !value) {
        return res.status(400).json({ error: { message: 'Opt-out token is required.' } });
      }
      try {
        const blocked = await service.optOutByToken(value.token);
        if (req.accepts(['json', 'html']) === 'html') {
          return res
            .status(200)
            .type('html')
            .send(
              `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ProtectHerZone Opt-out</title></head>` +
                `<body><main><h1>Notifications blocked</h1><p>You will not receive further alerts or invitations for this contact entry.</p></main></body></html>`,
            );
        }
        return res.json(blocked);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  return router;
}
