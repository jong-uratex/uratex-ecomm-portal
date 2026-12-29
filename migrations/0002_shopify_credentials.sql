-- Add server-side Shopify app credentials and generated access token storage
-- Apply via: npx wrangler d1 execute uratex-ecomm-db --file=./migrations/0002_shopify_credentials.sql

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
