CREATE TABLE IF NOT EXISTS users_v2 (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  name TEXT,
  password_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO users_v2 (id, name, created_at, updated_at)
SELECT id, username, created_at, updated_at FROM users;

CREATE TABLE IF NOT EXISTS pinterest_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pinterest_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  business_name TEXT,
  profile_image TEXT,
  account_type TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  token_type TEXT NOT NULL DEFAULT 'bearer',
  scope TEXT,
  expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users_v2(id) ON DELETE CASCADE,
  UNIQUE(user_id, pinterest_user_id)
);

INSERT OR IGNORE INTO pinterest_accounts (
  id, user_id, pinterest_user_id, username, business_name, profile_image, account_type,
  access_token, refresh_token, token_type, scope, expires_at, refresh_token_expires_at,
  created_at, updated_at
)
SELECT
  id, id, pinterest_user_id, username, business_name, profile_image, account_type,
  access_token, refresh_token, token_type, scope, expires_at, refresh_token_expires_at,
  created_at, updated_at
FROM users;

CREATE TABLE IF NOT EXISTS sessions_v2 (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users_v2(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO sessions_v2 (id, user_id, expires_at, created_at)
SELECT id, user_id, expires_at, created_at FROM sessions;

DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;

ALTER TABLE users_v2 RENAME TO users;
ALTER TABLE sessions_v2 RENAME TO sessions;

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_pinterest_accounts_user_id ON pinterest_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_pinterest_accounts_pid ON pinterest_accounts(pinterest_user_id);
