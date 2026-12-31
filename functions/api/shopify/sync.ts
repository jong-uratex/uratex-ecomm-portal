import { requireAuth } from '../../_shared/auth';
import {
  CfPagesContext,
  hasReadAllOrdersScope,
  jsonResponse,
  normalizeShopifyOrder,
  normalizeShopifyProductVariants,
  resolveShopifyConfig,
  SAFE_PAGE_INFO_REGEX,
  sanitizeIsoDateParam,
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
      skusCount: 0,
      orders: [],
      inventory: [],
      hasMore: false,
      nextPageInfo: null,
      message:
        'No Shopify Admin API access token is stored yet. Generate one in Settings after installing the app on your store.',
    });
  }

  let body: {
    resource?: unknown;
    pageInfo?: unknown;
    limit?: unknown;
    createdAtMin?: unknown;
    createdAtMax?: unknown;
  } = {};
  try {
    const rawText = await context.request.text();
    if (rawText) body = JSON.parse(rawText) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid sync request payload.' }, 400);
  }

  const resource =
    body.resource === 'orders' || body.resource === 'products' ? body.resource : 'both';
  const rawLimit = Number(body.limit);
  const limit = Number.isFinite(rawLimit) ? Math.min(250, Math.max(1, Math.round(rawLimit))) : 250;
  const pageInfo = typeof body.pageInfo === 'string' ? body.pageInfo.trim() : '';
  const createdAtMin = sanitizeIsoDateParam(body.createdAtMin);
  const createdAtMax = sanitizeIsoDateParam(body.createdAtMax);

  if (pageInfo && !SAFE_PAGE_INFO_REGEX.test(pageInfo)) {
    return jsonResponse({ error: 'Invalid Shopify pagination cursor.' }, 400);
  }

  const syncedAt = new Date().toISOString();
  const readAllOrders = hasReadAllOrdersScope(config.tokenScope);

  if (resource === 'orders') {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    if (pageInfo) {
      params.set('page_info', pageInfo);
    } else {
      params.set('status', 'any');
      if (createdAtMin) params.set('created_at_min', createdAtMin);
      if (createdAtMax) params.set('created_at_max', createdAtMax);
    }
    const path = `/orders.json?${params.toString()}`;
    const ordersRes = await shopifyRequest(config, path);
    if (!ordersRes.ok) {
      return jsonResponse(
        { live: false, error: ordersRes.error || 'Shopify orders sync failed.' },
        ordersRes.status >= 400 && ordersRes.status < 500 ? ordersRes.status : 502
      );
    }
    const rawOrders = (ordersRes.data as { orders?: Record<string, unknown>[] })?.orders || [];
    const orders = rawOrders.map((o) => normalizeShopifyOrder(o));
    const nextPageInfo = ordersRes.nextPageInfo || null;
    return jsonResponse({
      live: true,
      resource: 'orders',
      storeDomain: config.storeDomain,
      syncedAt,
      ordersCount: orders.length,
      orders,
      nextPageInfo,
      hasMore: Boolean(nextPageInfo),
      hasReadAllOrdersScope: readAllOrders,
      message: `Fetched ${orders.length} orders from ${config.storeDomain}.`,
    });
  }

  if (resource === 'products') {
    const path = pageInfo
      ? `/products.json?limit=${limit}&page_info=${encodeURIComponent(pageInfo)}`
      : `/products.json?limit=${limit}`;
    const productsRes = await shopifyRequest(config, path);
    if (!productsRes.ok) {
      return jsonResponse(
        { live: false, error: productsRes.error || 'Shopify products sync failed.' },
        productsRes.status >= 400 && productsRes.status < 500 ? productsRes.status : 502
      );
    }
    const rawProducts =
      (productsRes.data as { products?: Record<string, unknown>[] })?.products || [];
    const inventory = rawProducts.flatMap((p) => normalizeShopifyProductVariants(p));
    const nextPageInfo = productsRes.nextPageInfo || null;
    return jsonResponse({
      live: true,
      resource: 'products',
      storeDomain: config.storeDomain,
      syncedAt,
      productsCount: rawProducts.length,
      skusCount: inventory.length,
      inventory,
      nextPageInfo,
      hasMore: Boolean(nextPageInfo),
      message: `Fetched ${rawProducts.length} products (${inventory.length} SKUs) from ${config.storeDomain}.`,
    });
  }

  const [ordersRes, productsRes] = await Promise.all([
    shopifyRequest(config, `/orders.json?status=any&limit=${limit}`),
    shopifyRequest(config, `/products.json?limit=${limit}`),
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
  const orders = rawOrders.map((o) => normalizeShopifyOrder(o));
  const inventory = rawProducts.flatMap((p) => normalizeShopifyProductVariants(p));

  const message = productsRes.ok
    ? `Synced ${orders.length} orders and ${rawProducts.length} products (${inventory.length} SKUs) from ${config.storeDomain}.`
    : `Synced ${orders.length} orders from ${config.storeDomain} (products skipped: ${productsRes.error || 'missing read_products scope'}).`;

  return jsonResponse({
    live: true,
    resource: 'both',
    storeDomain: config.storeDomain,
    syncedAt,
    ordersCount: orders.length,
    productsCount: rawProducts.length,
    skusCount: inventory.length,
    orders,
    inventory,
    ordersNextPageInfo: ordersRes.nextPageInfo || null,
    ordersHasMore: Boolean(ordersRes.nextPageInfo),
    productsNextPageInfo: productsRes.ok ? productsRes.nextPageInfo || null : null,
    productsHasMore: productsRes.ok ? Boolean(productsRes.nextPageInfo) : false,
    hasReadAllOrdersScope: readAllOrders,
    message,
  });
};
