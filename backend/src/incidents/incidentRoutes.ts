import express, { type RequestHandler } from 'express';
import { tokenBodySchema } from '../contacts/contactService.js';
import { escapeHtml, type createIncidentService } from './incidentService.js';
import { createUserOrIpRateLimit, handleServiceError, routeParam, wrapAsync } from '../security/authMiddleware.js';

type IncidentService = ReturnType<typeof createIncidentService>;

export function createIncidentRoutes(options: {
  service: IncidentService;
  authenticated: RequestHandler;
  incidentRateLimitMax?: number;
}) {
  const { service, authenticated, incidentRateLimitMax = 60 } = options;
  const router = express.Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  const incidentCreateLimit = createUserOrIpRateLimit(
    incidentRateLimitMax,
    'Too many alert requests. Try again shortly.',
  );
  const publicLimit = createUserOrIpRateLimit(120, 'Too many requests. Try again shortly.');

  router.get(
    '/incidents',
    authenticated,
    wrapAsync(async (req, res) => {
      const incidents = await service.listIncidents(req.identity!.sub);
      res.json({ incidents });
    }),
  );

  router.post(
    '/incidents',
    authenticated,
    incidentCreateLimit,
    wrapAsync(async (req, res) => {
      try {
        const result = await service.createIncident(
          req.identity!.sub,
          req.get('Idempotency-Key'),
          req.body,
        );
        return res.status(202).json(result);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.get(
    '/incidents/:id',
    authenticated,
    wrapAsync(async (req, res) => {
      try {
        const incident = await service.getIncident(req.identity!.sub, routeParam(req, 'id'));
        return res.json(incident);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/incidents/:id/cancel',
    authenticated,
    wrapAsync(async (req, res) => {
      try {
        const incident = await service.cancelIncident(req.identity!.sub, routeParam(req, 'id'));
        return res.json(incident);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/provider/events',
    publicLimit,
    wrapAsync(async (req, res) => {
      try {
        const outcome = await service.processProviderWebhook({
          timestampHeader: req.get('X-Provider-Timestamp'),
          signatureHeader: req.get('X-Provider-Signature'),
          rawBody: req.rawBody,
          body: req.body,
        });
        return res.status(200).json(outcome);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.get(
    '/recipient/ack/:token',
    publicLimit,
    wrapAsync(async (req, res) => {
      const view = await service.inspectRecipientAck(routeParam(req, 'token'));
      if (!view) {
        return res.status(404).json({ error: { message: 'Check-in link unavailable.' } });
      }
      return res.json(view);
    }),
  );

  router.post(
    '/recipient/ack',
    publicLimit,
    express.urlencoded({ extended: false, limit: '2kb' }),
    wrapAsync(async (req, res) => {
      const { error, value } = tokenBodySchema.validate(req.body, { convert: false });
      if (error || !value) {
        return res.status(400).json({ error: { message: 'Acknowledgement token is required.' } });
      }
      try {
        const result = await service.confirmRecipientAck(value.token);
        if (req.accepts(['json', 'html']) === 'html') {
          return res
            .status(200)
            .type('html')
            .send(
              `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Check-in acknowledged</title></head>` +
                `<body><main><h1>Check-in acknowledged</h1><p>Thank you. Your acknowledgement has been recorded at ${escapeHtml(
                  result.acknowledgedAt ? result.acknowledgedAt.toISOString() : '',
                )}.</p></main></body></html>`,
            );
        }
        return res.json(result);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  return router;
}

export function createAckPageHandler(service: IncidentService): RequestHandler {
  return wrapAsync(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Robots-Tag', 'noindex, nofollow');

    const token = routeParam(req, 'token');
    const view = await service.inspectRecipientAck(token);
    if (!view) {
      return res
        .status(404)
        .type('html')
        .send(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Check-in unavailable</title></head>` +
            `<body><main><h1>Check-in link unavailable</h1><p>This link is invalid or no longer active.</p></main></body></html>`,
        );
    }

    if (req.accepts(['html', 'json']) === 'json') {
      return res.json(view);
    }

    const safeToken = escapeHtml(token);
    const safeSender = escapeHtml(view.senderName);
    const safeLabel = escapeHtml(view.contactLabel);

    let bodyHtml = '';
    if (view.contactRevoked) {
      bodyHtml = `<p>Access for ${safeLabel} has been revoked or blocked.</p>`;
    } else if (view.cancelled) {
      bodyHtml = `<p>${safeSender} cancelled this check-in request.</p>`;
    } else if (view.alreadyAcknowledged) {
      bodyHtml = `<p>You already acknowledged this check-in request for ${safeSender}.</p>`;
    } else {
      bodyHtml =
        `<p>${safeSender} sent a safety check-in request to you (${safeLabel}).</p>` +
        `<p>Click below only after you have reviewed this message.</p>` +
        `<form method="POST" action="/api/v1/recipient/ack">` +
        `<input type="hidden" name="token" value="${safeToken}" />` +
        `<button type="submit">Confirm I saw this check-in</button>` +
        `</form>`;
    }

    const optOutHtml = view.contactRevoked
      ? ''
      : `<form method="POST" action="/api/v1/contacts/opt-out" style="margin-top:16px;">` +
        `<input type="hidden" name="token" value="${safeToken}" />` +
        `<button type="submit">Opt out of future messages</button>` +
        `</form>`;

    return res
      .status(200)
      .type('html')
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
          `<meta name="referrer" content="no-referrer"><title>ProtectHerZone Safety Check-in</title></head>` +
          `<body><main style="font-family:system-ui,sans-serif;max-width:520px;margin:40px auto;padding:16px;">` +
          `<p><strong>Rehearsal / Demo Mode</strong></p>` +
          `<h1>Safety check-in</h1>${bodyHtml}${optOutHtml}` +
          `</main></body></html>`,
      );
  });
}
