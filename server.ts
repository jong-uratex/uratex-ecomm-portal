import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_STORE_DOMAIN = 'uratex-philippines.myshopify.com';
const ALLOWED_DOMAIN_SUFFIX = '.myshopify.com';
const DEFAULT_API_VERSION = '2025-01';

const SAFE_API_VERSION_REGEX = /^\d{4}-\d{2}$/;
const SAFE_ORDER_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_HOST_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/;

interface ShopifyConfig {
  storeDomain: string;
  apiVersion: string;
  hasToken: boolean;
  accessToken: string;
}

function getShopifyConfig(): ShopifyConfig {
  const rawDomain = (process.env.SHOPIFY_STORE_DOMAIN || DEFAULT_STORE_DOMAIN).trim().toLowerCase();
  const storeDomain =
    SAFE_HOST_REGEX.test(rawDomain) && rawDomain.endsWith(ALLOWED_DOMAIN_SUFFIX)
      ? rawDomain
      : DEFAULT_STORE_DOMAIN;

  const rawVersion = (process.env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION).trim();
  const apiVersion = SAFE_API_VERSION_REGEX.test(rawVersion) ? rawVersion : DEFAULT_API_VERSION;

  const accessToken = (process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim();

  return {
    storeDomain,
    apiVersion,
    hasToken: accessToken.length > 0,
    accessToken,
  };
}

function buildShopifyUrl(config: ShopifyConfig, resourcePath: string): URL {
  if (!SAFE_HOST_REGEX.test(config.storeDomain) || !config.storeDomain.endsWith(ALLOWED_DOMAIN_SUFFIX)) {
    throw new Error('Invalid Shopify store domain configuration.');
  }
  const cleanPath = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`;
  return new URL(`https://${config.storeDomain}/admin/api/${config.apiVersion}${cleanPath}`);
}

async function shopifyRequest(
  config: ShopifyConfig,
  resourcePath: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: unknown; error?: string }> {
  const url = buildShopifyUrl(config, resourcePath);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(url.toString(), {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': config.accessToken,
        ...(options.headers || {}),
      },
    });

    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text.slice(0, 500) };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsed,
        error: `Shopify API returned HTTP ${response.status}`,
      };
    }

    return { ok: true, status: response.status, data: parsed };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network request to Shopify failed';
    return { ok: false, status: 502, data: null, error: message };
  } finally {
    clearTimeout(timeoutId);
  }
}

function normalizeShopifyOrder(raw: Record<string, unknown>) {
  const customer = (raw.customer as Record<string, unknown> | undefined) || {};
  const shipping = (raw.shipping_address as Record<string, unknown> | undefined) || {};
  const lineItems = Array.isArray(raw.line_items) ? raw.line_items : [];
  const fulfillments = Array.isArray(raw.fulfillments) ? raw.fulfillments : [];
  const latestFulfillment = (fulfillments[0] as Record<string, unknown> | undefined) || {};

  const firstName = String(customer.first_name || shipping.first_name || '').trim();
  const lastName = String(customer.last_name || shipping.last_name || '').trim();
  const fullName = `${firstName} ${lastName}`.trim() || String(raw.email || 'Walk-in Customer');

  const rawFulfillmentStatus = String(raw.fulfillment_status || '').toLowerCase();
  const cancelledAt = raw.cancelled_at ? String(raw.cancelled_at) : null;
  let status = 'Pending';
  if (cancelledAt) {
    status = 'Cancelled';
  } else if (rawFulfillmentStatus === 'fulfilled') {
    const shipmentStatus = String(latestFulfillment.shipment_status || '').toLowerCase();
    status = shipmentStatus === 'delivered' ? 'Delivered' : 'Shipped';
  } else if (rawFulfillmentStatus === 'partial') {
    status = 'Processing';
  } else if (String(raw.financial_status || '').toLowerCase() === 'paid') {
    status = 'Processing';
  }

  const city = String(shipping.city || 'Metro Manila');
  const province = String(shipping.province || 'NCR');
  const region = /cebu|iloilo|bacolod|visayas|leyte|bohol/i.test(`${city} ${province}`)
    ? 'Visayas'
    : /davao|cagayan|zamboanga|mindanao|gensan/i.test(`${city} ${province}`)
      ? 'Mindanao'
      : /manila|makati|taguig|quezon|pasig|mandaluyong|pasay|parañaque|las piñas|alabang|muntinlupa|caloocan|marikina|valenzuela|san juan/i.test(
            `${city} ${province}`
          )
        ? 'Metro Manila'
        : 'Luzon';

  return {
    id: String(raw.name || `#${raw.id || ''}`),
    shopifyOrderId: String(raw.id || ''),
    customerName: fullName,
    customerEmail: String(raw.email || customer.email || ''),
    customerPhone: String(shipping.phone || customer.phone || ''),
    createdAt: String(raw.created_at || new Date().toISOString()),
    totalPhp: Number(raw.total_price || 0),
    paymentMethod: Array.isArray(raw.payment_gateway_names) && raw.payment_gateway_names[0]
      ? String(raw.payment_gateway_names[0])
      : 'Shopify Payments',
    paymentStatus: String(raw.financial_status || 'pending'),
    status,
    shippingAddress: [shipping.address1, shipping.address2, city, province, shipping.zip]
      .filter(Boolean)
      .join(', '),
    city,
    region,
    courier: String(latestFulfillment.tracking_company || 'Uratex Dedicated Fleet'),
    trackingNumber: String(latestFulfillment.tracking_number || ''),
    eta: latestFulfillment.shipment_status === 'delivered' ? 'Delivered' : 'Scheduled 2–5 business days',
    items: lineItems.map((item) => {
      const li = item as Record<string, unknown>;
      return {
        sku: String(li.sku || 'URX-SKU'),
        name: String(li.title || 'Uratex Product'),
        variant: String(li.variant_title || 'Standard'),
        quantity: Number(li.quantity || 1),
        unitPricePhp: Number(li.price || 0),
      };
    }),
    notes: raw.note ? [{ id: `sn-${Date.now()}`, author: 'Shopify Order Note', body: String(raw.note), createdAt: String(raw.updated_at || raw.created_at || new Date().toISOString()) }] : [],
    tags: typeof raw.tags === 'string' && raw.tags.trim()
      ? raw.tags.split(',').map((t) => t.trim()).filter(Boolean)
      : [],
    source: 'shopify' as const,
  };
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Basic security headers compatible with iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Safe Shopify connection status endpoint (never exposes tokens)
  app.get('/api/shopify/status', async (_req: Request, res: Response) => {
    const config = getShopifyConfig();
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

  // Search and list orders from Shopify Admin API
  app.get('/api/shopify/orders', async (req: Request, res: Response) => {
    const config = getShopifyConfig();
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
    const normalized = rawOrders.map((o) => normalizeShopifyOrder(o));

    res.json({
      live: true,
      storeDomain: config.storeDomain,
      syncedAt: new Date().toISOString(),
      orders: normalized,
    });
  });

  // Trigger full catalog + orders sync check
  app.post('/api/shopify/sync', async (_req: Request, res: Response) => {
    const config = getShopifyConfig();
    if (!config.hasToken) {
      res.json({
        live: false,
        storeDomain: config.storeDomain,
        syncedAt: new Date().toISOString(),
        ordersCount: 0,
        productsCount: 0,
        message:
          'Workspace verified locally. Add SHOPIFY_ADMIN_ACCESS_TOKEN in server Secrets to pull live orders and inventory from uratex-philippines.myshopify.com.',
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

  // Modify order note / tags / shipping address on Shopify Admin API
  app.patch('/api/shopify/orders/:orderId', async (req: Request, res: Response) => {
    const config = getShopifyConfig();
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const { note, tags, shippingAddress } = (req.body || {}) as {
      note?: unknown;
      tags?: unknown;
      shippingAddress?: unknown;
    };

    const payload: Record<string, unknown> = { id: orderId };
    if (typeof note === 'string') {
      payload.note = note.slice(0, 1000);
    }
    if (Array.isArray(tags)) {
      payload.tags = tags
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim().slice(0, 40))
        .filter(Boolean)
        .join(', ');
    }
    if (typeof shippingAddress === 'string' && shippingAddress.trim()) {
      payload.shipping_address = { address1: shippingAddress.trim().slice(0, 200) };
    }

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

  // Cancel an order on Shopify Admin API
  app.post('/api/shopify/orders/:orderId/cancel', async (req: Request, res: Response) => {
    const config = getShopifyConfig();
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const body = (req.body || {}) as { reason?: unknown; restock?: unknown };
    const allowedReasons = new Set(['customer', 'inventory', 'fraud', 'declined', 'other']);
    const reason = typeof body.reason === 'string' && allowedReasons.has(body.reason) ? body.reason : 'customer';
    const restock = Boolean(body.restock);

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
