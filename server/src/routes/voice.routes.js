import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { requireCsrf } from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { transcribeStoreAudio } from '../voice/voice.service.js';

export function createVoiceRoutes({ db, config, voiceProvider }) {
  const router = Router();
  const tempUploadDir = path.join(os.tmpdir(), 'dukaan-saathi-voice');
  fs.mkdirSync(tempUploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, tempUploadDir),
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.audio`),
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: config.voiceMaxBytes,
      files: 1,
    },
  });

  const voiceRateLimiter = createRateLimiter({
    windowMs: config.voiceRateLimitWindowMs,
    max: config.voiceRateLimitMax,
    keyGenerator: (req) => `${req.storeId}:${req.user?.id || req.ip}`,
  });

  router.get('/status', (_req, res) => {
    const configured = Boolean(voiceProvider?.isConfigured());
    return res.json({
      configured,
      provider: voiceProvider?.name || 'Wispr Flow',
      message: configured
        ? 'Speech recognition is ready.'
        : 'Speech recognition is not configured.',
    });
  });

  router.post(
    '/transcribe',
    voiceRateLimiter,
    requireCsrf,
    (req, res, next) => {
      upload.single('audio')(req, res, (err) => {
        if (!err) return next();
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: 'file_too_large',
            message: `Audio file exceeds maximum size of ${config.voiceMaxBytes} bytes`,
          });
        }
        return res.status(400).json({
          error: 'upload_error',
          message: err?.message || 'Invalid multipart audio upload',
        });
      });
    },
    async (req, res, next) => {
      const tempFilePath = req.file?.path;
      try {
        if (!voiceProvider || !voiceProvider.isConfigured()) {
          return res.status(503).json({
            status: 'not_configured',
            message: 'Speech recognition is not configured.',
          });
        }

        if (!req.file || !tempFilePath) {
          return res.status(400).json({
            error: 'missing_audio',
            message: 'Multipart field "audio" is required',
          });
        }

        const fileBuffer = await fs.promises.readFile(tempFilePath);
        const result = await transcribeStoreAudio({
          db,
          storeId: req.storeId,
          fileBuffer,
          mimeType: req.file.mimetype,
          voiceProvider,
          config,
        });

        return res.status(result.httpStatus).json(result.body);
      } catch (err) {
        return next(err);
      } finally {
        if (tempFilePath) {
          await fs.promises.unlink(tempFilePath).catch(() => {});
        }
      }
    }
  );

  return router;
}
