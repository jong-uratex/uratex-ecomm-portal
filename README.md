# Uratex Ecomm Portal

React (Vite) Customer Service & E-Commerce operations portal for `uratex-philippines.myshopify.com`, ready for **Cloudflare Pages** hosting with Cloudflare Pages Functions (`/api/*`).

## Local Development

```bash
npm install
npm run dev
```

Runs Vite + Express API proxy on `http://localhost:3000`.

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
   - `SHOPIFY_ADMIN_ACCESS_TOKEN` = *(your Shopify Admin API token as an encrypted Secret)*

Cloudflare automatically detects `functions/api/` and deploys all `/api/shopify/*` proxy endpoints alongside your static React app. `public/_routes.json`, `public/_redirects`, and `public/_headers` configure edge routing and SPA fallback.

### Option 2: Wrangler CLI
```bash
npm run deploy:cf
```

## Notes
- Without `SHOPIFY_ADMIN_ACCESS_TOKEN` configured (or when hosted strictly as static `dist/`), the app runs smoothly in persistent local workspace mode.
- All Shopify credentials remain strictly server-side inside Cloudflare Pages Functions environment secrets.
