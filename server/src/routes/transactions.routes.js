import { Router } from 'express';
import {
  getTransactionById,
  listTransactions,
  reverseTransaction,
} from '../ledger/ledgerService.js';
import { requireCsrf } from '../middleware/csrf.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { confirmTransaction } from '../services/confirmation.service.js';
import {
  CreateTransactionSchema,
  ListTransactionsQuerySchema,
  ReverseTransactionSchema,
} from '../validators/transaction.schema.js';

export function createTransactionsRoutes({ db }) {
  const router = Router();

  router.post('/', requireCsrf, validateBody(CreateTransactionSchema), (req, res, next) => {
    try {
      const headerKey = req.get('idempotency-key');
      const payload = {
        ...req.validatedBody,
        idempotencyKey: req.validatedBody.idempotencyKey || headerKey || null,
      };
      const { transaction, created, customerBalance } = confirmTransaction({
        db,
        storeId: req.storeId,
        payload,
      });
      return res.status(created ? 201 : 200).json({
        transaction,
        idempotentReplay: !created,
        customerBalance,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/', validateQuery(ListTransactionsQuerySchema), (req, res, next) => {
    try {
      const result = listTransactions(db, req.storeId, req.validatedQuery);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const transaction = getTransactionById(db, req.storeId, req.params.id);
      return res.json({ transaction });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/:id/reverse',
    requireCsrf,
    validateBody(ReverseTransactionSchema),
    (req, res, next) => {
      try {
        const headerKey = req.get('idempotency-key');
        const payload = {
          ...req.validatedBody,
          idempotencyKey: req.validatedBody.idempotencyKey || headerKey || null,
        };
        const { transaction, created } = reverseTransaction(
          db,
          req.storeId,
          req.params.id,
          payload
        );
        return res.status(created ? 201 : 200).json({ transaction, idempotentReplay: !created });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
