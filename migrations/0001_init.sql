-- Uratex Ecomm Portal Cloudflare D1 (SQLite) Schema
-- Apply via: npx wrangler d1 execute uratex-ecomm-db --file=./migrations/0001_init.sql

CREATE TABLE IF NOT EXISTS workspace_snapshots (
  id TEXT PRIMARY KEY,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  shopify_order_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  status TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  total_php REAL NOT NULL,
  region TEXT NOT NULL,
  city TEXT NOT NULL,
  courier TEXT NOT NULL,
  tracking_number TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_region ON orders(region);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_name);

CREATE TABLE IF NOT EXISTS inquiry_tickets (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  customer_name TEXT NOT NULL,
  category TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL,
  assignee TEXT NOT NULL,
  sla_target_hours INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON inquiry_tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_order ON inquiry_tickets(order_id);

CREATE TABLE IF NOT EXISTS rma_claims (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  claim_type TEXT NOT NULL,
  status TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_items (
  sku TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  warehouse TEXT NOT NULL,
  on_hand INTEGER NOT NULL,
  reserved INTEGER NOT NULL,
  reorder_point INTEGER NOT NULL,
  unit_price_php REAL NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_transfers (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL,
  from_warehouse TEXT NOT NULL,
  to_warehouse TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  status TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_audit_sessions (
  id TEXT PRIMARY KEY,
  warehouse TEXT NOT NULL,
  auditor TEXT NOT NULL,
  total_variance_units INTEGER NOT NULL,
  total_variance_php REAL NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  shopify_domain TEXT,
  order_ref TEXT,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhooks_received ON webhook_events(received_at DESC);

CREATE TABLE IF NOT EXISTS shopify_credentials (
  id TEXT PRIMARY KEY,
  store_url TEXT NOT NULL,
  api_version TEXT NOT NULL DEFAULT '2025-01',
  client_id TEXT NOT NULL DEFAULT '',
  client_secret TEXT NOT NULL DEFAULT '',
  access_token TEXT NOT NULL DEFAULT '',
  token_scope TEXT NOT NULL DEFAULT '',
  token_expires_in INTEGER,
  token_expires_at TEXT,
  token_generated_at TEXT,
  updated_at TEXT NOT NULL
);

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
