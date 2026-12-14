CREATE TABLE IF NOT EXISTS feed_sources (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  feed_url TEXT NOT NULL,
  poll_interval_minutes INTEGER NOT NULL DEFAULT 60,
  max_items_per_run INTEGER NOT NULL DEFAULT 2,
  targets_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  etag TEXT,
  last_modified TEXT,
  last_checked_at INTEGER,
  next_run_at INTEGER NOT NULL,
  last_status TEXT,
  last_error TEXT,
  published_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS feed_seen_items (
  id TEXT PRIMARY KEY,
  feed_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  item_title TEXT,
  item_link TEXT,
  pin_id TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (feed_id) REFERENCES feed_sources(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(feed_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_feed_sources_user_id ON feed_sources(user_id);
CREATE INDEX IF NOT EXISTS idx_feed_sources_due ON feed_sources(enabled, next_run_at);
CREATE INDEX IF NOT EXISTS idx_feed_seen_feed_id ON feed_seen_items(feed_id);
