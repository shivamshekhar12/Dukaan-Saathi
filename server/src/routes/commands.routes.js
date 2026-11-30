import { Router } from 'express';
import { parseStoreCommand } from '../ai/command.parser.js';
import { ParseCommandRequestSchema } from '../ai/command.schema.js';
import { requireCsrf } from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';

export function createCommandsRoutes({ db, geminiClient }) {
  const router = Router();

  const parseRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    keyGenerator: (req) => `${req.storeId}:${req.user?.id || req.ip}`,
  });

  router.post(
    '/parse',
    parseRateLimiter,
    requireCsrf,
    validateBody(ParseCommandRequestSchema),
    async (req, res, next) => {
      try {
        const result = await parseStoreCommand({
          db,
          storeId: req.storeId,
          text: req.validatedBody.text,
          geminiClient,
        });
        return res.json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
