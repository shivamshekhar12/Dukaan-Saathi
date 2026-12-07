import { createTransaction, getCustomerBalance } from '../ledger/ledgerService.js';
import { reconcileCustomerReminders } from '../reminders/reminderService.js';
import { AppError } from '../middleware/errorHandler.js';
import { CreateTransactionSchema } from '../validators/transaction.schema.js';

/**
 * Independently validates the full transaction confirmation payload against
 * CreateTransactionSchema, enforces trusted storeId ownership, writes the
 * immutable ledger entry idempotently, and returns the updated customer balance.
 */
export async function confirmTransaction({ db, storeId, payload }) {
  const parsed = CreateTransactionSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(400, 'validation_error', 'Invalid transaction confirmation payload', {
      details: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  const { transaction, created } = await createTransaction(db, storeId, parsed.data);

  const customerBalance = transaction.customerId
    ? await getCustomerBalance(db, storeId, transaction.customerId)
    : null;

  if (transaction.customerId && !db?.isFirestore) {
    reconcileCustomerReminders(db, storeId, transaction.customerId);
  }

  return {
    transaction,
    created,
    customerBalance,
  };
}
