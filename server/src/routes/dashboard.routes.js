import { Router } from 'express';
import { z } from 'zod';
import { listTransactions } from '../ledger/ledgerService.js';
import { validateQuery } from '../middleware/validate.js';
import {
  getDailySummary,
  getExtendedDailySummary,
} from '../summaries/dailySummary.service.js';
import { getIstDateString } from '../summaries/time.js';

const SummaryQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be in YYYY-MM-DD format')
    .optional(),
});

const RecentTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function createDashboardRoutes({ db }) {
  const router = Router();

  router.get('/summary', validateQuery(SummaryQuerySchema), async (req, res, next) => {
    try {
      const istDate = req.validatedQuery.date || getIstDateString();
      const summary = await getDailySummary(db, req.storeId, istDate);
      return res.json(summary);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/summary-extended', validateQuery(SummaryQuerySchema), async (req, res, next) => {
    try {
      const istDate = req.validatedQuery.date || getIstDateString();
      const summary = await getExtendedDailySummary(db, req.storeId, istDate);
      return res.json(summary);
    } catch (err) {
      return next(err);
    }
  });

  router.get(
    '/recent-transactions',
    validateQuery(RecentTransactionsQuerySchema),
    async (req, res, next) => {
      try {
        const { page, limit } = req.validatedQuery;
        const result = await listTransactions(db, req.storeId, { page, limit });
        return res.json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
