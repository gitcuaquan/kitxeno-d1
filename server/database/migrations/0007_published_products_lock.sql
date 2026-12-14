ALTER TABLE pin_drafts ADD COLUMN product_key TEXT;

CREATE TABLE IF NOT EXISTS published_products (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  product_key TEXT NOT NULL,
  pinterest_user_id TEXT NOT NULL,
  pinterest_account_id TEXT,
  account_username TEXT NOT NULL,
  board_id TEXT NOT NULL,
  board_name TEXT,
  pin_id TEXT,
  pinterest_pin_id TEXT,
  product_title TEXT NOT NULL,
  product_link TEXT,
  image_url TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (pinterest_account_id) REFERENCES pinterest_accounts(id) ON DELETE SET NULL,
  FOREIGN KEY (pin_id) REFERENCES pin_drafts(id) ON DELETE SET NULL,
  UNIQUE(user_id, product_key, pinterest_user_id)
);

CREATE INDEX IF NOT EXISTS idx_pin_drafts_product_key ON pin_drafts(user_id, product_key);
CREATE INDEX IF NOT EXISTS idx_published_products_user_key ON published_products(user_id, product_key);
