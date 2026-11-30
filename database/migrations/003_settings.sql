CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'en',
  voice_enabled INTEGER NOT NULL DEFAULT 0 CHECK (voice_enabled IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_settings_store_id ON settings(store_id);
