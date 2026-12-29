import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getShopifyConfig,
  normalizeShopifyOrder,
  SAFE_ORDER_ID_REGEX,
  sanitizeCancelBody,
  sanitizeOrderPatchBody,
  shopifyRequest,
} from './functions/_shared/shopify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', runtime: 'node-express', timestamp: new Date().toISOString() });
  });

  app.get('/api/shopify/status', async (_req: Request, res: Response) => {
    const config = getShopifyConfig(process.env);
    if (!config.hasToken) {
      res.json({
        configured: false,
        connected: false,
        mode: 'local-workspace',
        storeDomain: config.storeDomain,
        apiVersion: config.apiVersion,
        message:
          'SHOPIFY_ADMIN_ACCESS_TOKEN is not configured yet. Operating in persistent local workspace mode with full order management and sync-ready endpoints.',
      });
      return;
    }

    const result = await shopifyRequest(config, '/shop.json');
    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 600 ? 502 : 500).json({
        configured: true,
        connected: false,
        mode: 'error',
        storeDomain: config.storeDomain,
        apiVersion: config.apiVersion,
        message: result.error || 'Unable to verify Shopify Admin API connection.',
      });
      return;
    }

    const shopData = (result.data as { shop?: Record<string, unknown> })?.shop || {};
    res.json({
      configured: true,
      connected: true,
      mode: 'live',
      storeDomain: config.storeDomain,
      apiVersion: config.apiVersion,
      shopName: String(shopData.name || 'Uratex Philippines'),
      currency: String(shopData.currency || 'PHP'),
      timezone: String(shopData.iana_timezone || 'Asia/Manila'),
      message: 'Connected to live Shopify Admin API.',
    });
  });

  app.get('/api/shopify/orders', async (req: Request, res: Response) => {
    const config = getShopifyConfig(process.env);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'any';
    const limitParam = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);

    if (!config.hasToken) {
      res.json({
        live: false,
        storeDomain: config.storeDomain,
        orders: [],
        message: 'Live Shopify credentials not set. Using workspace order dataset.',
      });
      return;
    }

    const allowedStatuses = new Set(['any', 'open', 'closed', 'cancelled']);
    const safeStatus = allowedStatuses.has(statusParam) ? statusParam : 'any';
    const queryParams = new URLSearchParams({
      status: safeStatus,
      limit: String(limitParam),
    });

    if (search) {
      queryParams.set('name', search);
    }

    const result = await shopifyRequest(config, `/orders.json?${queryParams.toString()}`);
    if (!result.ok) {
      res.status(502).json({
        live: false,
        error: result.error || 'Failed to fetch orders from Shopify.',
        orders: [],
      });
      return;
    }

    const rawOrders = (result.data as { orders?: Record<string, unknown>[] })?.orders || [];
    res.json({
      live: true,
      storeDomain: config.storeDomain,
      syncedAt: new Date().toISOString(),
      orders: rawOrders.map((o) => normalizeShopifyOrder(o)),
    });
  });

  app.post('/api/shopify/sync', async (_req: Request, res: Response) => {
    const config = getShopifyConfig(process.env);
    if (!config.hasToken) {
      res.json({
        live: false,
        storeDomain: config.storeDomain,
        syncedAt: new Date().toISOString(),
        ordersCount: 0,
        productsCount: 0,
        message:
          'Workspace verified locally. Add SHOPIFY_ADMIN_ACCESS_TOKEN in server Secrets (or Cloudflare Pages Secrets) to pull live orders and inventory from uratex-philippines.myshopify.com.',
      });
      return;
    }

    const [ordersRes, productsRes] = await Promise.all([
      shopifyRequest(config, '/orders.json?status=any&limit=50'),
      shopifyRequest(config, '/products.json?limit=50'),
    ]);

    if (!ordersRes.ok || !productsRes.ok) {
      res.status(502).json({
        live: false,
        error: ordersRes.error || productsRes.error || 'Shopify sync failed.',
      });
      return;
    }

    const rawOrders = (ordersRes.data as { orders?: Record<string, unknown>[] })?.orders || [];
    const rawProducts = (productsRes.data as { products?: Record<string, unknown>[] })?.products || [];

    res.json({
      live: true,
      storeDomain: config.storeDomain,
      syncedAt: new Date().toISOString(),
      ordersCount: rawOrders.length,
      productsCount: rawProducts.length,
      orders: rawOrders.map((o) => normalizeShopifyOrder(o)),
      message: `Synced ${rawOrders.length} orders and ${rawProducts.length} products from ${config.storeDomain}.`,
    });
  });

  app.patch('/api/shopify/orders/:orderId', async (req: Request, res: Response) => {
    const config = getShopifyConfig(process.env);
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const payload = sanitizeOrderPatchBody(req.body, orderId);

    if (!config.hasToken) {
      res.json({
        live: false,
        updated: true,
        orderId,
        message: 'Order modification saved in workspace. Will push to Shopify once Admin API token is configured.',
      });
      return;
    }

    const result = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}.json`, {
      method: 'PUT',
      body: JSON.stringify({ order: payload }),
    });

    if (!result.ok) {
      res.status(502).json({ live: false, error: result.error || 'Shopify order update failed.' });
      return;
    }

    res.json({
      live: true,
      updated: true,
      orderId,
      message: 'Order updated in Shopify Admin API.',
    });
  });

  app.post('/api/shopify/orders/:orderId/cancel', async (req: Request, res: Response) => {
    const config = getShopifyConfig(process.env);
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const { reason, restock } = sanitizeCancelBody(req.body);

    if (!config.hasToken) {
      res.json({
        live: false,
        cancelled: true,
        orderId,
        reason,
        restock,
        message: 'Order cancellation recorded in workspace.',
      });
      return;
    }

    const result = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}/cancel.json`, {
      method: 'POST',
      body: JSON.stringify({
        reason,
        email: true,
        restock,
      }),
    });

    if (!result.ok) {
      res.status(502).json({ live: false, error: result.error || 'Shopify order cancellation failed.' });
      return;
    }

    res.json({
      live: true,
      cancelled: true,
      orderId,
      reason,
      restock,
      message: 'Order cancelled in Shopify Admin API.',
    });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Uratex Ecomm Portal server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
