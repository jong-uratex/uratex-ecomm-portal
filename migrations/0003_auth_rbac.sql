-- Uratex Ecomm Portal Auth & RBAC Schema
-- Apply via: npx wrangler d1 execute uratex-ecomm-db --file=./migrations/0003_auth_rbac.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'agent', 'viewer')),
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);

-- Seed initial portal administrator (salted PBKDF2-SHA256 hash; never plaintext).
-- Override via ADMIN_PASSWORD Cloudflare Pages Secret or change password in-app.
INSERT OR IGNORE INTO users (
  id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
) VALUES (
  'usr-admin-jenor',
  'jenor.ricafort@uratex.com.ph',
  'Jenor Ricafort',
  'admin',
  'pbkdf2_sha256$100000$NwKIAa+TcsNJDSYNWoOFpw==$bF72Vkzq0QjAsrZmlaHGSSr2xZUnn7J+dsT4158Wc8g=',
  1,
  'system-seed',
  NULL,
  '2026-12-28T00:00:00.000Z',
  '2026-12-28T00:00:00.000Z'
);
