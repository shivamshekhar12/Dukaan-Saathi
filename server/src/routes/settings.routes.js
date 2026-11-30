import { Router } from 'express';
import { z } from 'zod';
import { requireCsrf } from '../middleware/csrf.js';
import { validateBody } from '../middleware/validate.js';

const UpdateSettingsSchema = z
  .object({
    language: z.enum(['en', 'hi', 'hinglish']).optional(),
    voiceEnabled: z.boolean().optional(),
  })
  .refine((v) => v.language !== undefined || v.voiceEnabled !== undefined, {
    message: 'At least one setting must be provided',
  });

export function createSettingsRoutes({ db }) {
  const router = Router();

  const selectStmt = db.prepare(
    'SELECT id, store_id, language, voice_enabled FROM settings WHERE store_id = ?'
  );

  router.get('/', (req, res) => {
    const row = selectStmt.get(req.storeId);
    if (!row) {
      return res.status(404).json({
        error: 'settings_not_found',
        message: 'Store settings not found',
      });
    }

    return res.json({
      settings: {
        id: row.id,
        storeId: row.store_id,
        language: row.language,
        voiceEnabled: row.voice_enabled === 1,
      },
    });
  });

  router.patch('/', requireCsrf, validateBody(UpdateSettingsSchema), (req, res) => {
    const current = selectStmt.get(req.storeId);
    if (!current) {
      return res.status(404).json({
        error: 'settings_not_found',
        message: 'Store settings not found',
      });
    }

    const nextLanguage = req.validatedBody.language ?? current.language;
    const nextVoice =
      req.validatedBody.voiceEnabled !== undefined
        ? req.validatedBody.voiceEnabled
          ? 1
          : 0
        : current.voice_enabled;

    db.prepare('UPDATE settings SET language = ?, voice_enabled = ? WHERE store_id = ?').run(
      nextLanguage,
      nextVoice,
      req.storeId
    );

    const updated = selectStmt.get(req.storeId);
    return res.json({
      settings: {
        id: updated.id,
        storeId: updated.store_id,
        language: updated.language,
        voiceEnabled: updated.voice_enabled === 1,
      },
    });
  });

  return router;
}
