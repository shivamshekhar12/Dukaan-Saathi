import { Router } from 'express';
import { z } from 'zod';
import { requireCsrf } from '../middleware/csrf.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  getReminderSettings,
  listReminderLogs,
  runAutoUdhaarReminders,
  updateReminderSettings,
} from '../reminders/reminderService.js';
import { getMessagingStatus } from '../services/messagingProvider.js';

const UpdateReminderSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    intervalDays: z.coerce.number().int().min(1).max(90).optional(),
    channel: z.enum(['sms', 'whatsapp']).optional(),
  })
  .refine(
    (val) =>
      val.enabled !== undefined ||
      val.intervalDays !== undefined ||
      val.channel !== undefined,
    { message: 'At least one reminder setting field must be provided' }
  );

const ListReminderLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export function createRemindersRoutes({ db, config = {} } = {}) {
  const router = Router();

  router.get('/settings', (req, res, next) => {
    try {
      const settings = getReminderSettings(db, req.storeId);
      const messaging = getMessagingStatus(config);
      return res.json({ settings, messaging });
    } catch (err) {
      return next(err);
    }
  });

  router.patch(
    '/settings',
    requireCsrf,
    validateBody(UpdateReminderSettingsSchema),
    (req, res, next) => {
      try {
        const settings = updateReminderSettings(db, req.storeId, req.validatedBody);
        const messaging = getMessagingStatus(config);
        return res.json({ settings, messaging });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/logs', validateQuery(ListReminderLogsQuerySchema), (req, res, next) => {
    try {
      const { limit } = req.validatedQuery;
      const logs = listReminderLogs(db, req.storeId, { limit });
      return res.json({ logs });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/run', requireCsrf, async (req, res, next) => {
    try {
      const result = await runAutoUdhaarReminders(db, config, req.storeId, { force: true });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
