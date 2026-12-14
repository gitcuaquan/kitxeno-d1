CREATE TABLE IF NOT EXISTS catalog_batches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pinterest_account_id TEXT,
  account_username TEXT NOT NULL,
  catalog_id TEXT,
  country TEXT NOT NULL,
  language TEXT NOT NULL,
  operation TEXT NOT NULL DEFAULT 'UPSERT',
  batch_id TEXT,
  item_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  response_json TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (pinterest_account_id) REFERENCES pinterest_accounts(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_batches_user_id ON catalog_batches(user_id);
CREATE INDEX IF NOT EXISTS idx_catalog_batches_batch_id ON catalog_batches(batch_id);
