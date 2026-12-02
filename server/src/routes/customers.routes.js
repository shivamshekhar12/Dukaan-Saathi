import { Router } from 'express';
import {
  archiveCustomer,
  createCustomer,
  getCustomerById,
  listCustomers,
  restoreCustomer,
  updateCustomer,
} from '../customers/customerService.js';
import { getCustomerBalance, listTransactions } from '../ledger/ledgerService.js';
import { requireCsrf } from '../middleware/csrf.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  CreateCustomerSchema,
  ListCustomersQuerySchema,
  UpdateCustomerSchema,
} from '../validators/customer.schema.js';
import { ListTransactionsQuerySchema } from '../validators/transaction.schema.js';

export function createCustomersRoutes({ db }) {
  const router = Router();

  router.post('/', requireCsrf, validateBody(CreateCustomerSchema), async (req, res, next) => {
    try {
      const customer = await createCustomer(db, req.storeId, req.validatedBody);
      return res.status(201).json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/', validateQuery(ListCustomersQuerySchema), async (req, res, next) => {
    try {
      const { search, includeArchived, page, limit, offset } = req.validatedQuery;
      const result = await listCustomers(db, req.storeId, {
        search: search || '',
        includeArchived: includeArchived === 'true',
        page,
        limit,
        offset,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const customer = await getCustomerById(db, req.storeId, req.params.id);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/:id', requireCsrf, validateBody(UpdateCustomerSchema), async (req, res, next) => {
    try {
      const customer = await updateCustomer(db, req.storeId, req.params.id, req.validatedBody);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/archive', requireCsrf, async (req, res, next) => {
    try {
      const customer = await archiveCustomer(db, req.storeId, req.params.id);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/restore', requireCsrf, async (req, res, next) => {
    try {
      const customer = await restoreCustomer(db, req.storeId, req.params.id);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.get(
    '/:id/transactions',
    validateQuery(ListTransactionsQuerySchema),
    async (req, res, next) => {
      try {
        const result = await listTransactions(db, req.storeId, {
          ...req.validatedQuery,
          customerId: req.params.id,
        });
        return res.json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/:id/balance', async (req, res, next) => {
    try {
      const balance = await getCustomerBalance(db, req.storeId, req.params.id);
      return res.json(balance);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
