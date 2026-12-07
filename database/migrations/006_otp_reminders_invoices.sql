-- Migration 006: Phone OTP Auth, Automatic Udhaar Reminders, and Digital Invoices
ALTER TABLE users ADD COLUMN phone TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique ON users(phone) WHERE phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS phone_otps (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_phone_otps_phone_created ON phone_otps(phone, created_at DESC);

CREATE TABLE IF NOT EXISTS reminder_settings (
  store_id TEXT PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  interval_days INTEGER NOT NULL DEFAULT 3,
  channel TEXT NOT NULL DEFAULT 'sms',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder_logs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  due_paise INTEGER NOT NULL,
  cycle_key TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'sms',
  status TEXT NOT NULL,
  provider_message_id TEXT,
  error_message TEXT,
  sent_at TEXT NOT NULL,
  cancelled_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reminder_logs_dedup
  ON reminder_logs(store_id, customer_id, cycle_key)
  WHERE cancelled_at IS NULL;

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
  customer_phone TEXT,
  invoice_number TEXT NOT NULL,
  invoice_type TEXT NOT NULL DEFAULT 'gst_invoice'
    CHECK (invoice_type IN ('gst_invoice', 'bill_of_supply', 'simple_receipt')),
  shop_name TEXT NOT NULL,
  shop_gstin TEXT,
  items_json TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL,
  payment_mode TEXT NOT NULL DEFAULT 'cash',
  paid_paise INTEGER NOT NULL DEFAULT 0,
  balance_due_paise INTEGER NOT NULL DEFAULT 0,
  linked_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(store_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS idx_invoices_store_created ON invoices(store_id, created_at DESC);
