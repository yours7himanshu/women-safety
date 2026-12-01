import express, { type RequestHandler } from 'express';
import { createUserOrIpRateLimit, handleServiceError, routeParam, wrapAsync } from '../security/authMiddleware.js';
import type { createJourneyService } from './journeyService.js';

type JourneyService = ReturnType<typeof createJourneyService>;

export function createJourneyRoutes(options: {
  service: JourneyService;
  authenticated: RequestHandler;
}) {
  const { service, authenticated } = options;
  const router = express.Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  const journeyWriteLimit = createUserOrIpRateLimit(60, 'Too many journey requests. Try again shortly.');

  router.get(
    '/journeys',
    authenticated,
    wrapAsync(async (req, res) => {
      const journeys = await service.listJourneys(req.identity!.sub);
      return res.json({ journeys });
    }),
  );

  router.get(
    '/journeys/:id',
    authenticated,
    wrapAsync(async (req, res) => {
      try {
        const journey = await service.getJourney(req.identity!.sub, routeParam(req, 'id'));
        return res.json(journey);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/journeys',
    authenticated,
    journeyWriteLimit,
    wrapAsync(async (req, res) => {
      try {
        const journey = await service.createJourney(req.identity!.sub, req.body);
        return res.status(201).json(journey);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/journeys/:id/check-in',
    authenticated,
    journeyWriteLimit,
    wrapAsync(async (req, res) => {
      try {
        const journey = await service.checkInJourney(req.identity!.sub, routeParam(req, 'id'));
        return res.json(journey);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/journeys/:id/extend',
    authenticated,
    journeyWriteLimit,
    wrapAsync(async (req, res) => {
      try {
        const journey = await service.extendJourney(req.identity!.sub, routeParam(req, 'id'), req.body);
        return res.json(journey);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  router.post(
    '/journeys/:id/cancel',
    authenticated,
    journeyWriteLimit,
    wrapAsync(async (req, res) => {
      try {
        const journey = await service.cancelJourney(req.identity!.sub, routeParam(req, 'id'));
        return res.json(journey);
      } catch (err) {
        return handleServiceError(res, err);
      }
    }),
  );

  return router;
}
