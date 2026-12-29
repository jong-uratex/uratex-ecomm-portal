export interface ShopifyEnv {
  SHOPIFY_STORE_DOMAIN?: string;
  SHOPIFY_ADMIN_ACCESS_TOKEN?: string;
  SHOPIFY_API_VERSION?: string;
}

export interface CfPagesContext<E = ShopifyEnv> {
  request: Request;
  env: E;
  params: Record<string, string | string[] | undefined>;
}

export interface ShopifyConfig {
  storeDomain: string;
  apiVersion: string;
  hasToken: boolean;
  accessToken: string;
}

const DEFAULT_STORE_DOMAIN = 'uratex-philippines.myshopify.com';
const ALLOWED_DOMAIN_SUFFIX = '.myshopify.com';
const DEFAULT_API_VERSION = '2025-01';

export const SAFE_API_VERSION_REGEX = /^\d{4}-\d{2}$/;
export const SAFE_ORDER_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
export const SAFE_HOST_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/;

export function getShopifyConfig(env: ShopifyEnv): ShopifyConfig {
  const rawDomain = (env.SHOPIFY_STORE_DOMAIN || DEFAULT_STORE_DOMAIN).trim().toLowerCase();
  const storeDomain =
    SAFE_HOST_REGEX.test(rawDomain) && rawDomain.endsWith(ALLOWED_DOMAIN_SUFFIX)
      ? rawDomain
      : DEFAULT_STORE_DOMAIN;

  const rawVersion = (env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION).trim();
  const apiVersion = SAFE_API_VERSION_REGEX.test(rawVersion) ? rawVersion : DEFAULT_API_VERSION;

  const accessToken = (env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim();

  return {
    storeDomain,
    apiVersion,
    hasToken: accessToken.length > 0,
    accessToken,
  };
}

export function buildShopifyUrl(config: ShopifyConfig, resourcePath: string): URL {
  if (!SAFE_HOST_REGEX.test(config.storeDomain) || !config.storeDomain.endsWith(ALLOWED_DOMAIN_SUFFIX)) {
    throw new Error('Invalid Shopify store domain configuration.');
  }
  const cleanPath = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`;
  return new URL(`https://${config.storeDomain}/admin/api/${config.apiVersion}${cleanPath}`);
}

export async function shopifyRequest(
  config: ShopifyConfig,
  resourcePath: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: unknown; error?: string }> {
  const url = buildShopifyUrl(config, resourcePath);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const headers = new Headers(options.headers);
    headers.set('Content-Type', 'application/json');
    headers.set('X-Shopify-Access-Token', config.accessToken);

    const response = await fetch(url.toString(), {
      ...options,
      signal: controller.signal,
      headers,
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

export function normalizeShopifyOrder(raw: Record<string, unknown>) {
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
    paymentMethod:
      Array.isArray(raw.payment_gateway_names) && raw.payment_gateway_names[0]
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
    notes: raw.note
      ? [
          {
            id: `sn-${Date.now()}`,
            author: 'Shopify Order Note',
            body: String(raw.note),
            createdAt: String(raw.updated_at || raw.created_at || new Date().toISOString()),
          },
        ]
      : [],
    tags:
      typeof raw.tags === 'string' && raw.tags.trim()
        ? raw.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
    trackingHistory: [
      {
        id: `t-sync-${Date.now()}`,
        stage: status === 'Delivered' ? 'Delivered' : status === 'Shipped' ? 'In Transit' : 'Synced from Shopify',
        location: city,
        timestamp: String(raw.updated_at || raw.created_at || new Date().toISOString()),
        detail: `Status: ${status}`,
      },
    ],
    source: 'shopify' as const,
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
    },
  });
}

export function sanitizeOrderPatchBody(input: unknown, orderId: string): Record<string, unknown> {
  const { note, tags, shippingAddress } = (input && typeof input === 'object' ? input : {}) as {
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
  return payload;
}

export function sanitizeCancelBody(input: unknown): { reason: string; restock: boolean } {
  const body = (input && typeof input === 'object' ? input : {}) as {
    reason?: unknown;
    restock?: unknown;
  };
  const allowedReasons = new Set(['customer', 'inventory', 'fraud', 'declined', 'other']);
  const reason =
    typeof body.reason === 'string' && allowedReasons.has(body.reason) ? body.reason : 'customer';
  return { reason, restock: Boolean(body.restock) };
}
