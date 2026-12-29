# Uratex Ecomm Portal

React (Vite) Customer Service & E-Commerce operations portal for `uratex-philippines.myshopify.com`, ready for **Cloudflare Pages**, **Cloudflare Pages Functions** (`/api/*`), and **Cloudflare D1** shared persistence.

## Local Development

```bash
npm install
npm run dev
```

Runs Vite + Express API proxy on `http://localhost:3000`.

## Cloudflare D1 Database Setup

1. Create a D1 database:
   ```bash
   npx wrangler d1 create uratex-ecomm-db
   ```
2. Copy the returned `database_id` into `wrangler.toml` under `[[d1_databases]]`.
3. Apply the schema migrations:
   ```bash
   npx wrangler d1 execute uratex-ecomm-db --remote --file=./migrations/0001_init.sql
   npx wrangler d1 execute uratex-ecomm-db --remote --file=./migrations/0002_shopify_credentials.sql
   npx wrangler d1 execute uratex-ecomm-db --remote --file=./migrations/0003_auth_rbac.sql
   ```
4. In **Cloudflare Dashboard → Pages → Settings → Functions → D1 database bindings**, bind variable name `DB` to `uratex-ecomm-db`.

## Build & Deploy to Cloudflare Pages

### Option 1: Cloudflare Dashboard (Git)
1. Push this repository to GitHub or GitLab.
2. In **Cloudflare Dashboard → Workers & Pages → Create → Pages**, connect the repo.
3. Configure build settings:
   - **Framework preset**: Vite
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Add environment variables / secrets under **Settings → Environment variables**:
   - `SHOPIFY_STORE_DOMAIN` = `uratex-philippines.myshopify.com`
   - `SHOPIFY_API_VERSION` = `2025-01`
   - `SHOPIFY_ADMIN_ACCESS_TOKEN` = *(optional fallback; otherwise generate and store in Settings → Shopify token generator)*
   - `SHOPIFY_WEBHOOK_SECRET` = *(Shopify webhook signing secret for HMAC-SHA256 verification)*
   - `TOKEN_ENCRYPTION_KEY` = *(recommended 32+ char secret to encrypt stored `client_secret` and generated tokens at rest in D1)*
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` = *(optional override for the initial administrator account)*

### Option 2: Wrangler CLI
```bash
npm run deploy:cf
```

## Shopify Webhook Setup
Point Shopify Admin order/fulfillment webhooks (`orders/create`, `orders/updated`, `fulfillments/create`, `fulfillments/update`) to:
```
POST https://<your-pages-domain>/api/shopify/webhooks
```
Events are verified with constant-time HMAC-SHA256 before being saved into Cloudflare D1 (`webhook_events`).

## Notes
- Without `DB` bound or `SHOPIFY_ADMIN_ACCESS_TOKEN` set, the app runs seamlessly in persistent browser workspace mode.
- All Shopify credentials remain strictly server-side inside Cloudflare Pages Functions environment secrets.
