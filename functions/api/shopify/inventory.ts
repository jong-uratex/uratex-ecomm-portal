import { requireAuth } from '../../_shared/auth';
import {
  CfPagesContext,
  jsonResponse,
  resolveShopifyConfig,
  SAFE_SKU_REGEX,
  shopifyRequest,
} from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'workspace:read');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      storeDomain: config.storeDomain,
      levels: [],
      message: 'Live Shopify credentials not set. Using workspace inventory quantities.',
    });
  }

  const res = await shopifyRequest(config, '/products.json?limit=50');
  if (!res.ok) {
    return jsonResponse({ live: false, error: res.error || 'Failed to pull Shopify inventory.' }, 502);
  }

  const products = (res.data as { products?: Array<Record<string, unknown>> })?.products || [];
  const levels: Array<{ sku: string; onHand: number; title: string; variant: string; inventoryItemId: string }> = [];

  for (const product of products) {
    const variants = Array.isArray(product.variants) ? product.variants : [];
    for (const v of variants) {
      const variant = v as Record<string, unknown>;
      const sku = String(variant.sku || '').trim();
      if (!sku) continue;
      levels.push({
        sku,
        onHand: Math.max(0, Number(variant.inventory_quantity || 0)),
        title: String(product.title || 'Uratex Product'),
        variant: String(variant.title || 'Standard'),
        inventoryItemId: String(variant.inventory_item_id || ''),
      });
    }
  }

  return jsonResponse({
    live: true,
    storeDomain: config.storeDomain,
    syncedAt: new Date().toISOString(),
    levels,
  });
};

export const onRequestPost = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'inventory:manage');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  let body: { sku?: unknown; onHand?: unknown; locationId?: unknown } = {};
  try {
    body = (await context.request.json()) as { sku?: unknown; onHand?: unknown; locationId?: unknown };
  } catch {
    body = {};
  }

  const sku = String(body.sku || '').trim();
  const onHand = Number(body.onHand);
  if (!SAFE_SKU_REGEX.test(sku) || !Number.isFinite(onHand) || onHand < 0) {
    return jsonResponse({ error: 'Valid SKU and non-negative onHand quantity are required.' }, 400);
  }

  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      pushed: true,
      sku,
      onHand: Math.round(onHand),
      message: `Inventory count for ${sku} recorded (${Math.round(onHand)} units). Configure SHOPIFY_ADMIN_ACCESS_TOKEN for live push.`,
    });
  }

  // Resolve primary location if not supplied
  let locationId = typeof body.locationId === 'string' ? body.locationId.trim() : '';
  if (!locationId) {
    const locRes = await shopifyRequest(config, '/locations.json');
    const locations = (locRes.data as { locations?: Array<{ id?: number }> })?.locations || [];
    if (locations[0]?.id) {
      locationId = String(locations[0].id);
    }
  }

  const prodRes = await shopifyRequest(config, '/products.json?limit=100');
  const products = (prodRes.data as { products?: Array<Record<string, unknown>> })?.products || [];
  let inventoryItemId = '';
  for (const product of products) {
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const match = variants.find(
      (v) => String((v as Record<string, unknown>).sku || '').trim().toLowerCase() === sku.toLowerCase()
    ) as Record<string, unknown> | undefined;
    if (match?.inventory_item_id) {
      inventoryItemId = String(match.inventory_item_id);
      break;
    }
  }

  if (!locationId || !inventoryItemId) {
    return jsonResponse(
      { live: false, error: `SKU ${sku} or primary Shopify location not found.` },
      404
    );
  }

  const setRes = await shopifyRequest(config, '/inventory_levels/set.json', {
    method: 'POST',
    body: JSON.stringify({
      location_id: Number(locationId),
      inventory_item_id: Number(inventoryItemId),
      available: Math.round(onHand),
    }),
  });

  if (!setRes.ok) {
    return jsonResponse({ live: false, error: setRes.error || 'Failed to push stock to Shopify.' }, 502);
  }

  return jsonResponse({
    live: true,
    pushed: true,
    sku,
    onHand: Math.round(onHand),
    message: `Pushed ${Math.round(onHand)} units for ${sku} to Shopify.`,
  });
};
