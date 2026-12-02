import { Router } from 'express';
import { z } from 'zod';
import * as fsRepos from '../database/firestoreRepos.js';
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

  const getRow = async (storeId) => {
    if (db?.isFirestore) return fsRepos.getStoreSettingsRow(db.firestore, storeId);
    return db
      .prepare('SELECT id, store_id, language, voice_enabled FROM settings WHERE store_id = ?')
      .get(storeId);
  };

  router.get('/', async (req, res, next) => {
    try {
      const row = await getRow(req.storeId);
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
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/', requireCsrf, validateBody(UpdateSettingsSchema), async (req, res, next) => {
    try {
      let updated;
      if (db?.isFirestore) {
        updated = await fsRepos.updateStoreSettingsRow(
          db.firestore,
          req.storeId,
          req.validatedBody
        );
        if (!updated) {
          return res.status(404).json({
            error: 'settings_not_found',
            message: 'Store settings not found',
          });
        }
      } else {
        const current = await getRow(req.storeId);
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

        updated = await getRow(req.storeId);
      }

      return res.json({
        settings: {
          id: updated.id,
          storeId: updated.store_id,
          language: updated.language,
          voiceEnabled: updated.voice_enabled === 1,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
