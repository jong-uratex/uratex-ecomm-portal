import { requireAuth } from '../../../_shared/auth';
import {
  CfPagesContext,
  jsonResponse,
  normalizeShopifyOrder,
  resolveShopifyConfig,
  shopifyRequest,
} from '../../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'workspace:read');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  const url = new URL(context.request.url);
  const search = (url.searchParams.get('search') || '').trim().slice(0, 100);
  const statusParam = (url.searchParams.get('status') || 'any').trim().toLowerCase();
  const limitParam = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 100);

  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      storeDomain: config.storeDomain,
      orders: [],
      message: 'Live Shopify credentials not set. Using workspace order dataset.',
    });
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
    return jsonResponse(
      {
        live: false,
        error: result.error || 'Failed to fetch orders from Shopify.',
        orders: [],
      },
      502
    );
  }

  const rawOrders = (result.data as { orders?: Record<string, unknown>[] })?.orders || [];
  return jsonResponse({
    live: true,
    storeDomain: config.storeDomain,
    syncedAt: new Date().toISOString(),
    orders: rawOrders.map((o) => normalizeShopifyOrder(o)),
  });
};
