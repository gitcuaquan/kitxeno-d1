CREATE TABLE IF NOT EXISTS pin_drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  link TEXT,
  image_url TEXT NOT NULL,
  alt_text TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pin_publications (
  id TEXT PRIMARY KEY,
  pin_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  pinterest_account_id TEXT,
  account_username TEXT NOT NULL,
  board_id TEXT NOT NULL,
  board_name TEXT,
  pinterest_pin_id TEXT,
  status TEXT NOT NULL,
  error_message TEXT,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (pin_id) REFERENCES pin_drafts(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (pinterest_account_id) REFERENCES pinterest_accounts(id) ON DELETE SET NULL,
  UNIQUE(pin_id, pinterest_account_id, board_id)
);

CREATE INDEX IF NOT EXISTS idx_pin_drafts_user_id ON pin_drafts(user_id);
CREATE INDEX IF NOT EXISTS idx_pin_publications_pin_id ON pin_publications(pin_id);
CREATE INDEX IF NOT EXISTS idx_pin_publications_account_id ON pin_publications(pinterest_account_id);
CREATE INDEX IF NOT EXISTS idx_pin_publications_user_id ON pin_publications(user_id);
