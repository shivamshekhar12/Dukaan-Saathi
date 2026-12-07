import { Router } from 'express';
import {
  editTransaction,
  getCustomerBalance,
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

  router.post('/', requireCsrf, validateBody(CreateTransactionSchema), async (req, res, next) => {
    try {
      const headerKey = req.get('idempotency-key');
      const payload = {
        ...req.validatedBody,
        idempotencyKey: req.validatedBody.idempotencyKey || headerKey || null,
      };
      const { transaction, created, customerBalance } = await confirmTransaction({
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

  router.get('/', validateQuery(ListTransactionsQuerySchema), async (req, res, next) => {
    try {
      const result = await listTransactions(db, req.storeId, req.validatedQuery);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const transaction = await getTransactionById(db, req.storeId, req.params.id);
      return res.json({ transaction });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/:id/reverse',
    requireCsrf,
    validateBody(ReverseTransactionSchema),
    async (req, res, next) => {
      try {
        const headerKey = req.get('idempotency-key');
        const payload = {
          ...req.validatedBody,
          idempotencyKey: req.validatedBody.idempotencyKey || headerKey || null,
        };
        const { transaction, created } = await reverseTransaction(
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

  router.post(
    '/:id/edit',
    requireCsrf,
    validateBody(CreateTransactionSchema),
    async (req, res, next) => {
      try {
        const headerKey = req.get('idempotency-key');
        const payload = {
          ...req.validatedBody,
          idempotencyKey: req.validatedBody.idempotencyKey || headerKey || null,
        };
        const { transaction, created } = await editTransaction(
          db,
          req.storeId,
          req.params.id,
          payload
        );
        const customerBalance = transaction.customerId
          ? await getCustomerBalance(db, req.storeId, transaction.customerId)
          : null;
        return res.status(created ? 201 : 200).json({
          transaction,
          idempotentReplay: !created,
          customerBalance,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
