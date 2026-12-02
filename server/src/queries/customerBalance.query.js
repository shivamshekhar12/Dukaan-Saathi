import * as fsRepos from '../database/firestoreRepos.js';
import { getCustomerBalance } from '../ledger/ledgerService.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * Read-only customer balance query strictly scoped by storeId.
 * Never writes to the database.
 */
export function queryCustomerBalance(db, storeId, customerId) {
  if (db?.isFirestore) return fsRepos.queryCustomerBalance(db.firestore, storeId, customerId);
  const customer = db
    .prepare('SELECT id, name, archived_at FROM customers WHERE id = ? AND store_id = ?')
    .get(customerId, storeId);

  if (!customer) {
    throw new AppError(404, 'customer_not_found', 'Customer not found');
  }

  const bal = getCustomerBalance(db, storeId, customer.id);

  return {
    customer_id: customer.id,
    customer_name: customer.name,
    archived_at: customer.archived_at,
    balance_paise: bal.balancePaise,
    total_credit_paise: bal.totalCreditPaise,
    total_repayment_paise: bal.totalRepaymentPaise,
    transaction_count: bal.transactionCount,
  };
}
