import { Router } from 'express';
import {
  createSynthesizeSpeechSchema,
  getStoreSpeechStatus,
  synthesizeStoreSpeech,
} from '../ai/speechResponse.service.js';
import { requireCsrf } from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';

export function createSpeechRoutes({ db, config, ttsClient }) {
  const router = Router();
  const bodySchema = createSynthesizeSpeechSchema(config.ttsMaxTextLength);

  const ttsRateLimiter = createRateLimiter({
    windowMs: config.ttsRateLimitWindowMs,
    max: config.ttsRateLimitMax,
    keyGenerator: (req) => `${req.storeId}:${req.user?.id || req.ip}`,
  });

  router.get('/status', async (req, res, next) => {
    try {
      const status = await getStoreSpeechStatus({
        db,
        storeId: req.storeId,
        ttsClient,
        config,
      });
      return res.json(status);
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/synthesize',
    ttsRateLimiter,
    requireCsrf,
    validateBody(bodySchema),
    async (req, res, next) => {
      try {
        const { text, language } = req.validatedBody;
        const { audioBuffer, mimeType } = await synthesizeStoreSpeech({
          db,
          storeId: req.storeId,
          text,
          language,
          ttsClient,
        });

        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Length', String(audioBuffer.length));
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(audioBuffer);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
