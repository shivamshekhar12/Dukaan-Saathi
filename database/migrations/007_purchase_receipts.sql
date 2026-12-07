-- Migration 007: Purchase Receipt Intelligence (Suppliers, Verified Receipts, and Item Catalogue)
CREATE TABLE IF NOT EXISTS purchase_suppliers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  phone TEXT,
  gstin TEXT,
  address TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(store_id, normalized_name)
);
CREATE INDEX IF NOT EXISTS idx_purchase_suppliers_store ON purchase_suppliers(store_id, normalized_name);

CREATE TABLE IF NOT EXISTS purchase_receipts (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  supplier_id TEXT REFERENCES purchase_suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  supplier_phone TEXT,
  supplier_gstin TEXT,
  bill_number TEXT,
  bill_date TEXT NOT NULL,
  items_json TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  grand_total_paise INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'paid'
    CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
  paid_paise INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'verified'
    CHECK (verification_status IN ('verified', 'needs_review')),
  confidence_json TEXT,
  file_path TEXT,
  file_mime TEXT,
  file_original_name TEXT,
  linked_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  idempotency_key TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(store_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_purchase_receipts_store_date ON purchase_receipts(store_id, bill_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_receipts_supplier ON purchase_receipts(store_id, supplier_id);

CREATE TABLE IF NOT EXISTS purchase_item_catalogue (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  normalized_item_name TEXT NOT NULL,
  item_name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'pcs',
  last_rate_paise INTEGER NOT NULL DEFAULT 0,
  min_rate_paise INTEGER NOT NULL DEFAULT 0,
  max_rate_paise INTEGER NOT NULL DEFAULT 0,
  total_qty REAL NOT NULL DEFAULT 0,
  purchase_count INTEGER NOT NULL DEFAULT 0,
  last_supplier_id TEXT REFERENCES purchase_suppliers(id) ON DELETE SET NULL,
  last_supplier_name TEXT,
  last_purchased_at TEXT NOT NULL,
  price_history_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE(store_id, normalized_item_name)
);
CREATE INDEX IF NOT EXISTS idx_purchase_catalogue_store ON purchase_item_catalogue(store_id, last_purchased_at DESC);
