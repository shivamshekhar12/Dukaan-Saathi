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

  router.post('/', requireCsrf, validateBody(CreateCustomerSchema), (req, res, next) => {
    try {
      const customer = createCustomer(db, req.storeId, req.validatedBody);
      return res.status(201).json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/', validateQuery(ListCustomersQuerySchema), (req, res, next) => {
    try {
      const { search, includeArchived, page, limit, offset } = req.validatedQuery;
      const result = listCustomers(db, req.storeId, {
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

  router.get('/:id', (req, res, next) => {
    try {
      const customer = getCustomerById(db, req.storeId, req.params.id);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/:id', requireCsrf, validateBody(UpdateCustomerSchema), (req, res, next) => {
    try {
      const customer = updateCustomer(db, req.storeId, req.params.id, req.validatedBody);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/archive', requireCsrf, (req, res, next) => {
    try {
      const customer = archiveCustomer(db, req.storeId, req.params.id);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/restore', requireCsrf, (req, res, next) => {
    try {
      const customer = restoreCustomer(db, req.storeId, req.params.id);
      return res.json({ customer });
    } catch (err) {
      return next(err);
    }
  });

  router.get(
    '/:id/transactions',
    validateQuery(ListTransactionsQuerySchema),
    (req, res, next) => {
      try {
        const result = listTransactions(db, req.storeId, {
          ...req.validatedQuery,
          customerId: req.params.id,
        });
        return res.json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/:id/balance', (req, res, next) => {
    try {
      const balance = getCustomerBalance(db, req.storeId, req.params.id);
      return res.json(balance);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
