CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  phone TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customers_store_archived
  ON customers(store_id, archived_at);

CREATE INDEX IF NOT EXISTS idx_customers_store_normalized_name
  ON customers(store_id, normalized_name);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_active_unique_name
  ON customers(store_id, normalized_name)
  WHERE archived_at IS NULL;
