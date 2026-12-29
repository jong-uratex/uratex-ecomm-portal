import { requireAuth } from '../../_shared/auth';
import {
  CfPagesContext,
  jsonResponse,
  normalizeShopifyOrder,
  resolveShopifyConfig,
  shopifyRequest,
} from '../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'shopify:sync');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      storeDomain: config.storeDomain,
      syncedAt: new Date().toISOString(),
      ordersCount: 0,
      productsCount: 0,
      message:
        'No Shopify Admin API access token is stored yet. Generate one in Settings after installing the app on your store.',
    });
  }

  const [ordersRes, productsRes] = await Promise.all([
    shopifyRequest(config, '/orders.json?status=any&limit=50'),
    shopifyRequest(config, '/products.json?limit=50'),
  ]);

  if (!ordersRes.ok) {
    return jsonResponse(
      {
        live: false,
        error: ordersRes.error || 'Shopify orders sync failed.',
      },
      ordersRes.status >= 400 && ordersRes.status < 500 ? ordersRes.status : 502
    );
  }

  const rawOrders = (ordersRes.data as { orders?: Record<string, unknown>[] })?.orders || [];
  const rawProducts = productsRes.ok
    ? (productsRes.data as { products?: Record<string, unknown>[] })?.products || []
    : [];

  const message = productsRes.ok
    ? `Synced ${rawOrders.length} orders and ${rawProducts.length} products from ${config.storeDomain}.`
    : `Synced ${rawOrders.length} orders from ${config.storeDomain} (products skipped: ${productsRes.error || 'missing read_products scope'}).`;

  return jsonResponse({
    live: true,
    storeDomain: config.storeDomain,
    syncedAt: new Date().toISOString(),
    ordersCount: rawOrders.length,
    productsCount: rawProducts.length,
    orders: rawOrders.map((o) => normalizeShopifyOrder(o)),
    message,
  });
};
