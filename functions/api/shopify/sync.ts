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
        'Workspace verified locally. Add SHOPIFY_ADMIN_ACCESS_TOKEN in Cloudflare Pages Secrets to pull live orders and inventory from uratex-philippines.myshopify.com.',
    });
  }

  const [ordersRes, productsRes] = await Promise.all([
    shopifyRequest(config, '/orders.json?status=any&limit=50'),
    shopifyRequest(config, '/products.json?limit=50'),
  ]);

  if (!ordersRes.ok || !productsRes.ok) {
    return jsonResponse(
      {
        live: false,
        error: ordersRes.error || productsRes.error || 'Shopify sync failed.',
      },
      502
    );
  }

  const rawOrders = (ordersRes.data as { orders?: Record<string, unknown>[] })?.orders || [];
  const rawProducts = (productsRes.data as { products?: Record<string, unknown>[] })?.products || [];

  return jsonResponse({
    live: true,
    storeDomain: config.storeDomain,
    syncedAt: new Date().toISOString(),
    ordersCount: rawOrders.length,
    productsCount: rawProducts.length,
    orders: rawOrders.map((o) => normalizeShopifyOrder(o)),
    message: `Synced ${rawOrders.length} orders and ${rawProducts.length} products from ${config.storeDomain}.`,
  });
};
