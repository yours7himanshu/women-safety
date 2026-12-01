import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { createUserOrIpRateLimit, wrapAsync } from '../security/authMiddleware.js';
import { type AppLogger } from '../observability/logger.js';
import { createAssistant } from './assistant.js';
import { loadKnowledge } from './knowledge.js';
import { createProvider, type LLMProvider } from './providers.js';

const input = z.strictObject({ message: z.string().trim().min(1).max(800) });
const rateMessage = 'Guide request limit reached. Try again later.';

export function createAssistantRoutes(options: {
  env: NodeJS.ProcessEnv;
  authenticated: RequestHandler;
  logger: AppLogger;
  provider?: LLMProvider;
  knowledgeDirectory?: string;
}) {
  const router = Router();
  const ipLimit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: { message: rateMessage } },
  });
  const userLimit = createUserOrIpRateLimit(8, rateMessage);
  const query = createAssistant({
    knowledge: loadKnowledge(options.knowledgeDirectory),
    provider: options.provider ?? createProvider(options.env),
    record: (metrics) => options.logger.info(metrics, 'Assistant query completed'),
  });

  router.post('/query', ipLimit, options.authenticated, userLimit, wrapAsync(async (req, res) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return res.status(422).json({ error: { message: 'Enter a question of up to 800 characters.' } });
    res.json(await query(parsed.data.message));
  }));
  return router;
}
