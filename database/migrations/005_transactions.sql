CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('credit', 'repayment', 'sale', 'expense', 'purchase')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 10000000000),
  description TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reverses_id TEXT REFERENCES transactions(id) ON DELETE RESTRICT,
  idempotency_key TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_unique_reversal
  ON transactions(reverses_id)
  WHERE reverses_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_store_idempotency
  ON transactions(store_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_store_occurred
  ON transactions(store_id, occurred_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_store_customer
  ON transactions(store_id, customer_id, occurred_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_transactions_no_update
BEFORE UPDATE ON transactions
BEGIN
  SELECT RAISE(ABORT, 'transactions are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_transactions_no_delete
BEFORE DELETE ON transactions
BEGIN
  SELECT RAISE(ABORT, 'transactions are immutable');
END;
