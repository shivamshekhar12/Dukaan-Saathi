import { Router } from 'express';
import { z } from 'zod';
import { validateQuery } from '../middleware/validate.js';
import { queryCustomerBalance } from '../queries/customerBalance.query.js';

const CustomerBalanceQuerySchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    return {
      customer_id: raw.customer_id !== undefined ? raw.customer_id : raw.customerId,
    };
  },
  z.object({
    customer_id: z.string().trim().min(1, 'customer_id is required').max(128),
  })
);

export function createQueriesRoutes({ db }) {
  const router = Router();

  router.get('/customer-balance', validateQuery(CustomerBalanceQuerySchema), async (req, res, next) => {
    try {
      const result = await queryCustomerBalance(db, req.storeId, req.validatedQuery.customer_id);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
