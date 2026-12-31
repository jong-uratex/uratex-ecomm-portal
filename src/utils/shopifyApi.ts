import {
  InventoryItem,
  Order,
  OrderAdditionalDetail,
  OrderTimelineEvent,
  PortalState,
  ShopifyCredentialsStatus,
  ShopifyStatusResponse,
  WebhookEventSummary,
} from '../types/portal';
import { authFetch } from './authApi';

const FALLBACK_STATUS: ShopifyStatusResponse = {
  configured: false,
  connected: false,
  mode: 'local-workspace',
  storeDomain: 'uratex-philippines.myshopify.com',
  apiVersion: '2025-01',
  webhookSecretConfigured: false,
  message:
    'No live Shopify API endpoint detected. Operating in persistent local workspace mode.',
};

async function readJsonSafe<T>(res: Response): Promise<T | null> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return null;
  }
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchShopifyStatus(): Promise<ShopifyStatusResponse> {
  try {
    const res = await authFetch('/api/shopify/status');
    const data = await readJsonSafe<ShopifyStatusResponse>(res);
    return data || FALLBACK_STATUS;
  } catch {
    return FALLBACK_STATUS;
  }
}

export interface WorkspaceTableCounts {
  ordersCount: number;
  inventoryCount: number;
  ticketsCount: number;
  rmaCount: number;
  transfersCount: number;
  auditsCount: number;
}

export interface WorkspaceDirtyPayload {
  full?: boolean;
  orderIds?: string[];
  skus?: string[];
  ticketIds?: string[];
  rmaIds?: string[];
  transferIds?: string[];
  auditIds?: string[];
}

export async function fetchWorkspaceD1(): Promise<{
  d1Bound: boolean;
  updatedAt?: string;
  state: Partial<PortalState> | null;
  webhookEvents: WebhookEventSummary[];
  tableCounts?: WorkspaceTableCounts;
  needsTableBackfill?: boolean;
  error?: string;
}> {
  try {
    const res = await authFetch('/api/workspace');
    const data = await readJsonSafe<{
      d1Bound?: boolean;
      updatedAt?: string;
      error?: string;
      state?: Partial<PortalState> | null;
      tableCounts?: WorkspaceTableCounts;
      needsTableBackfill?: boolean;
      webhookEvents?: Array<{
        id: string;
        topic: string;
        shopify_domain?: string;
        shopifyDomain?: string;
        order_ref?: string;
        orderRef?: string;
        received_at?: string;
        receivedAt?: string;
      }>;
    }>(res);
    if (!data) {
      return { d1Bound: false, state: null, webhookEvents: [] };
    }
    if (!res.ok) {
      return {
        d1Bound: Boolean(data.d1Bound),
        state: null,
        webhookEvents: [],
        error: data.error || `Unable to load workspace from Cloudflare D1 (HTTP ${res.status}).`,
      };
    }
    const events: WebhookEventSummary[] = Array.isArray(data.webhookEvents)
      ? data.webhookEvents.map((e) => ({
          id: String(e.id || ''),
          topic: String(e.topic || 'unknown'),
          shopifyDomain: String(e.shopifyDomain || e.shopify_domain || ''),
          orderRef: String(e.orderRef || e.order_ref || ''),
          receivedAt: String(e.receivedAt || e.received_at || ''),
        }))
      : [];
    return {
      d1Bound: Boolean(data.d1Bound),
      updatedAt: data.updatedAt,
      state: data.state ?? null,
      webhookEvents: events,
      tableCounts: data.tableCounts,
      needsTableBackfill: Boolean(data.needsTableBackfill),
    };
  } catch (err) {
    return {
      d1Bound: false,
      state: null,
      webhookEvents: [],
      error: err instanceof Error ? err.message : 'Unable to reach workspace endpoint.',
    };
  }
}

export async function saveWorkspaceD1(
  state: PortalState,
  dirty?: WorkspaceDirtyPayload
): Promise<{
  d1Bound: boolean;
  saved: boolean;
  updatedAt?: string;
  savedOrdersCount?: number;
  savedInventoryCount?: number;
  tableCounts?: WorkspaceTableCounts;
  error?: string;
}> {
  try {
    const res = await authFetch('/api/workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dirty ? { state, dirty } : { state }),
    });
    const data = await readJsonSafe<{
      d1Bound?: boolean;
      saved?: boolean;
      updatedAt?: string;
      savedOrdersCount?: number;
      savedInventoryCount?: number;
      tableCounts?: WorkspaceTableCounts;
      error?: string;
    }>(res);
    if (!data) {
      return {
        d1Bound: false,
        saved: false,
        error: `Unexpected non-JSON response saving to D1 (HTTP ${res.status}).`,
      };
    }
    if (!res.ok) {
      return {
        d1Bound: data.d1Bound !== false,
        saved: false,
        error: data.error || `Failed to save workspace to D1 (HTTP ${res.status}).`,
      };
    }
    return {
      d1Bound: Boolean(data.d1Bound),
      saved: Boolean(data.saved),
      updatedAt: data.updatedAt,
      savedOrdersCount: data.savedOrdersCount,
      savedInventoryCount: data.savedInventoryCount,
      tableCounts: data.tableCounts,
    };
  } catch (err) {
    return {
      d1Bound: true,
      saved: false,
      error: err instanceof Error ? err.message : 'Network error saving workspace to D1.',
    };
  }
}

export interface ShopifySyncPageResponse {
  live: boolean;
  message: string;
  syncedAt?: string;
  ordersCount?: number;
  productsCount?: number;
  skusCount?: number;
  orders?: Partial<Order>[];
  inventory?: InventoryItem[];
  nextPageInfo?: string | null;
  hasMore?: boolean;
  hasReadAllOrdersScope?: boolean | null;
  ordersNextPageInfo?: string | null;
  ordersHasMore?: boolean;
  productsNextPageInfo?: string | null;
  productsHasMore?: boolean;
}

export async function triggerShopifySync(options?: {
  resource?: 'orders' | 'products' | 'both';
  pageInfo?: string | null;
  limit?: number;
  createdAtMin?: string;
  createdAtMax?: string;
}): Promise<ShopifySyncPageResponse> {
  const res = await authFetch('/api/shopify/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      resource: options?.resource || 'both',
      pageInfo: options?.pageInfo || undefined,
      limit: options?.limit || 250,
      createdAtMin: !options?.pageInfo ? options?.createdAtMin : undefined,
      createdAtMax: !options?.pageInfo ? options?.createdAtMax : undefined,
    }),
  });
  const data = await readJsonSafe<ShopifySyncPageResponse & { error?: string }>(res);

  if (!data) {
    return {
      live: false,
      syncedAt: new Date().toISOString(),
      message:
        'Static hosting mode active. Deploy with Cloudflare Pages Functions for live sync.',
    };
  }

  if (!res.ok) {
    throw new Error(data.error || data.message || 'Sync request failed');
  }
  return {
    live: Boolean(data.live),
    message: data.message || 'Sync complete.',
    syncedAt: data.syncedAt,
    ordersCount: data.ordersCount,
    productsCount: data.productsCount,
    skusCount: data.skusCount,
    orders: data.orders,
    inventory: Array.isArray(data.inventory) ? data.inventory : [],
    nextPageInfo: data.nextPageInfo || null,
    hasMore: Boolean(data.hasMore),
    hasReadAllOrdersScope:
      data.hasReadAllOrdersScope === undefined ? null : data.hasReadAllOrdersScope,
    ordersNextPageInfo: data.ordersNextPageInfo || null,
    ordersHasMore: Boolean(data.ordersHasMore),
    productsNextPageInfo: data.productsNextPageInfo || null,
    productsHasMore: Boolean(data.productsHasMore),
  };
}

export async function syncAllShopifyData(
  onProgress?: (label: string) => void,
  options?: { createdAtMin?: string; createdAtMax?: string; skipProducts?: boolean }
): Promise<{
  live: boolean;
  syncedAt: string;
  orders: Partial<Order>[];
  inventory: InventoryItem[];
  productsCount: number;
  hasReadAllOrdersScope: boolean | null;
  oldestOrderDate: string | null;
  newestOrderDate: string | null;
  message: string;
}> {
  const MAX_ORDER_PAGES = 400; // Up to 100,000 orders across 2023–2026+
  const MAX_PRODUCT_PAGES = 20; // Up to 5,000 products

  onProgress?.('Syncing orders...');
  const orderMap = new Map<string, Partial<Order>>();
  let orderCursor: string | null = null;
  let orderPage = 0;
  let syncedAt = new Date().toISOString();
  let ordersTruncated = false;
  let hasReadAllOrdersScope: boolean | null = null;

  while (orderPage < MAX_ORDER_PAGES) {
    const page = await triggerShopifySync({
      resource: 'orders',
      pageInfo: orderCursor,
      limit: 250,
      createdAtMin: options?.createdAtMin,
      createdAtMax: options?.createdAtMax,
    });
    if (!page.live) {
      return {
        live: false,
        syncedAt: page.syncedAt || syncedAt,
        orders: [],
        inventory: [],
        productsCount: 0,
        hasReadAllOrdersScope: null,
        oldestOrderDate: null,
        newestOrderDate: null,
        message: page.message,
      };
    }
    if (page.syncedAt) syncedAt = page.syncedAt;
    if (page.hasReadAllOrdersScope !== undefined) {
      hasReadAllOrdersScope = page.hasReadAllOrdersScope;
    }
    if (Array.isArray(page.orders)) {
      for (const ord of page.orders) {
        const key = String(ord.id || ord.shopifyOrderId || '');
        if (key) orderMap.set(key, ord);
      }
    }
    orderPage += 1;
    onProgress?.(`Syncing orders (${orderMap.size.toLocaleString('en-US')})...`);

    if (!page.hasMore || !page.nextPageInfo || page.nextPageInfo === orderCursor) {
      break;
    }
    orderCursor = page.nextPageInfo;
    if (orderPage === MAX_ORDER_PAGES) {
      ordersTruncated = true;
    }
  }

  const allOrders = Array.from(orderMap.values()).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const newestOrderDate = allOrders.length > 0 ? String(allOrders[0].createdAt || '') || null : null;
  const oldestOrderDate =
    allOrders.length > 0 ? String(allOrders[allOrders.length - 1].createdAt || '') || null : null;

  const allInventory: InventoryItem[] = [];
  let productsCount = 0;
  let productCursor: string | null = null;
  let productPage = 0;
  let productsWarning = '';
  let productsTruncated = false;

  if (!options?.skipProducts) {
    onProgress?.('Syncing products...');
    while (productPage < MAX_PRODUCT_PAGES) {
      try {
        const page = await triggerShopifySync({
          resource: 'products',
          pageInfo: productCursor,
          limit: 250,
        });
        if (!page.live) break;
        if (Array.isArray(page.inventory)) {
          allInventory.push(...page.inventory);
        }
        productsCount += Number(page.productsCount || 0);
        productPage += 1;
        onProgress?.(`Syncing SKUs (${allInventory.length})...`);

        if (!page.hasMore || !page.nextPageInfo || page.nextPageInfo === productCursor) {
          break;
        }
        productCursor = page.nextPageInfo;
        if (productPage === MAX_PRODUCT_PAGES) {
          productsTruncated = true;
        }
      } catch (err) {
        productsWarning = err instanceof Error ? err.message : 'Unable to sync products.';
        break;
      }
    }
  }

  const rangeNote =
    oldestOrderDate && newestOrderDate
      ? ` (${oldestOrderDate.slice(0, 10)} to ${newestOrderDate.slice(0, 10)})`
      : '';
  const orderNote = ordersTruncated
    ? `${allOrders.length.toLocaleString('en-US')} orders${rangeNote} (cap reached)`
    : `${allOrders.length.toLocaleString('en-US')} orders${rangeNote}`;
  const scopeNote =
    hasReadAllOrdersScope === false
      ? ' Note: Shopify only sends the last 60 days until read_all_orders is enabled in your Shopify app and the token is regenerated.'
      : '';
  const skuNote = productsTruncated
    ? `${productsCount} products / ${allInventory.length} SKUs (cap reached)`
    : `${productsCount} products (${allInventory.length} SKUs)`;

  const message = options?.skipProducts
    ? `Synced ${orderNote} from Shopify.${scopeNote}`
    : productsWarning
      ? `Synced ${orderNote} from Shopify (products skipped: ${productsWarning}).${scopeNote}`
      : `Synced ${orderNote} and ${skuNote} from Shopify.${scopeNote}`;

  return {
    live: true,
    syncedAt,
    orders: allOrders,
    inventory: allInventory,
    productsCount,
    hasReadAllOrdersScope,
    oldestOrderDate,
    newestOrderDate,
    message,
  };
}

export async function pullShopifyInventory(): Promise<{
  live: boolean;
  syncedAt?: string;
  levels: Array<{ sku: string; onHand: number; title: string; variant: string; inventoryItemId: string }>;
  message: string;
}> {
  const res = await authFetch('/api/shopify/inventory');
  const data = await readJsonSafe<{
    live?: boolean;
    syncedAt?: string;
    levels?: Array<{ sku: string; onHand: number; title: string; variant: string; inventoryItemId: string }>;
    message?: string;
    error?: string;
  }>(res);

  if (!data) {
    return {
      live: false,
      levels: [],
      message: 'Static mode active. Using workspace inventory quantities.',
    };
  }
  if (!res.ok) {
    throw new Error(data.error || 'Failed to pull Shopify inventory.');
  }
  return {
    live: Boolean(data.live),
    syncedAt: data.syncedAt,
    levels: Array.isArray(data.levels) ? data.levels : [],
    message: data.message || 'Shopify inventory pulled.',
  };
}

export async function pushShopifyInventory(payload: {
  sku: string;
  onHand: number;
  locationId?: string;
}): Promise<{ live: boolean; pushed: boolean; sku: string; onHand: number; message: string }> {
  const res = await authFetch('/api/shopify/inventory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<{
    live?: boolean;
    pushed?: boolean;
    sku?: string;
    onHand?: number;
    message?: string;
    error?: string;
  }>(res);
  if (!data) {
    return {
      live: false,
      pushed: true,
      sku: payload.sku,
      onHand: payload.onHand,
      message: `Saved ${payload.sku} count (${payload.onHand}) in workspace.`,
    };
  }
  if (!res.ok) {
    throw new Error(data.error || 'Failed to push inventory to Shopify.');
  }
  return {
    live: Boolean(data.live),
    pushed: Boolean(data.pushed),
    sku: data.sku || payload.sku,
    onHand: typeof data.onHand === 'number' ? data.onHand : payload.onHand,
    message: data.message || 'Inventory updated.',
  };
}

export async function patchShopifyOrder(
  shopifyOrderId: string,
  payload: {
    note?: string;
    tags?: string[];
    shippingAddress?: string;
    noteAttributes?: OrderAdditionalDetail[];
  }
): Promise<{ live: boolean; updated: boolean; message: string }> {
  const res = await authFetch(`/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<{ live?: boolean; updated?: boolean; message?: string; error?: string }>(res);
  if (!data) {
    return { live: false, updated: true, message: 'Saved locally in workspace.' };
  }
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update order on Shopify');
  }
  return { live: Boolean(data.live), updated: Boolean(data.updated), message: data.message || 'Updated.' };
}

export async function cancelShopifyOrder(
  shopifyOrderId: string,
  payload: { reason: string; restock: boolean }
): Promise<{ live: boolean; cancelled: boolean; message: string }> {
  const res = await authFetch(`/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<{ live?: boolean; cancelled?: boolean; message?: string; error?: string }>(res);
  if (!data) {
    return { live: false, cancelled: true, message: 'Cancellation saved locally in workspace.' };
  }
  if (!res.ok) {
    throw new Error(data.error || 'Failed to cancel order on Shopify');
  }
  return { live: Boolean(data.live), cancelled: Boolean(data.cancelled), message: data.message || 'Cancelled.' };
}

export async function refundShopifyOrder(
  shopifyOrderId: string,
  payload: { amountPhp: number; reason: string; restock: boolean; notifyCustomer?: boolean }
): Promise<{ live: boolean; refunded: boolean; amountPhp: number; message: string }> {
  const res = await authFetch(`/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}/refund`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<{
    live?: boolean;
    refunded?: boolean;
    amountPhp?: number;
    message?: string;
    error?: string;
  }>(res);
  if (!data) {
    return {
      live: false,
      refunded: true,
      amountPhp: payload.amountPhp,
      message: `Refund of ₱${payload.amountPhp.toLocaleString('en-PH')} saved locally in workspace.`,
    };
  }
  if (!res.ok) {
    throw new Error(data.error || 'Failed to process refund on Shopify.');
  }
  return {
    live: Boolean(data.live),
    refunded: Boolean(data.refunded),
    amountPhp: data.amountPhp ?? payload.amountPhp,
    message: data.message || 'Refund processed.',
  };
}

export async function fetchShopifyOrderEvents(
  shopifyOrderId: string
): Promise<{ live: boolean; events: OrderTimelineEvent[]; error?: string }> {
  try {
    const res = await authFetch(
      `/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}/events`
    );
    const data = await readJsonSafe<{
      live?: boolean;
      events?: OrderTimelineEvent[];
      error?: string;
    }>(res);
    if (!data) {
      return { live: false, events: [] };
    }
    if (!res.ok) {
      return { live: false, events: [], error: data.error };
    }
    return {
      live: Boolean(data.live),
      events: Array.isArray(data.events) ? data.events : [],
    };
  } catch (err) {
    return {
      live: false,
      events: [],
      error: err instanceof Error ? err.message : 'Unable to fetch order events.',
    };
  }
}

export async function fulfillShopifyOrder(
  shopifyOrderId: string,
  payload: {
    courier: string;
    trackingNumber?: string;
    trackingUrl?: string;
    notifyCustomer?: boolean;
    lineItems?: Array<{ sku: string; name?: string; quantity: number }>;
  }
): Promise<{
  live: boolean;
  fulfilled: boolean;
  fulfillmentStatus: 'Fulfilled' | 'Partially fulfilled';
  courier: string;
  trackingNumber: string;
  trackingUrl?: string;
  message: string;
}> {
  const safeTracking = (payload.trackingNumber || '').trim();
  const res = await authFetch(`/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}/fulfill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, trackingNumber: safeTracking }),
  });
  const data = await readJsonSafe<{
    live?: boolean;
    fulfilled?: boolean;
    fulfillmentStatus?: 'Fulfilled' | 'Partially fulfilled';
    courier?: string;
    trackingNumber?: string;
    trackingUrl?: string;
    message?: string;
    error?: string;
  }>(res);
  const fallbackStatus =
    payload.lineItems && payload.lineItems.length > 0 ? 'Partially fulfilled' : 'Fulfilled';
  if (!data) {
    return {
      live: false,
      fulfilled: true,
      fulfillmentStatus: fallbackStatus,
      courier: payload.courier,
      trackingNumber: safeTracking,
      trackingUrl: payload.trackingUrl,
      message: safeTracking
        ? `Fulfillment ${safeTracking} saved locally in workspace.`
        : 'Order marked as fulfilled locally in workspace.',
    };
  }
  if (!res.ok) {
    throw new Error(data.error || 'Failed to create fulfillment on Shopify.');
  }
  return {
    live: Boolean(data.live),
    fulfilled: Boolean(data.fulfilled),
    fulfillmentStatus: data.fulfillmentStatus || fallbackStatus,
    courier: data.courier || payload.courier,
    trackingNumber: data.trackingNumber || safeTracking,
    trackingUrl: data.trackingUrl || payload.trackingUrl,
    message: data.message || 'Order marked as fulfilled.',
  };
}

export interface WebhookLogSummary {
  total: number;
  synced: number;
  failed: number;
  ignored: number;
}

export async function fetchWebhookLog(): Promise<{
  d1Bound: boolean;
  events: WebhookEventSummary[];
  summary: WebhookLogSummary;
}> {
  const res = await authFetch('/api/shopify/webhooks/log');
  const data = await readJsonSafe<{
    d1Bound?: boolean;
    events?: WebhookEventSummary[];
    summary?: WebhookLogSummary;
    error?: string;
  }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to load webhook retry log.');
  }
  return {
    d1Bound: Boolean(data?.d1Bound),
    events: Array.isArray(data?.events) ? data.events : [],
    summary: data?.summary || { total: 0, synced: 0, failed: 0, ignored: 0 },
  };
}

export async function retryWebhookEvent(payload: {
  id?: string;
  retryAllFailed?: boolean;
}): Promise<{ retried: number; succeeded: number; failed: number }> {
  const res = await authFetch('/api/shopify/webhooks/retry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<{
    retried?: number;
    succeeded?: number;
    failed?: number;
    error?: string;
  }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to retry webhook.');
  }
  return {
    retried: Number(data?.retried || 0),
    succeeded: Number(data?.succeeded || 0),
    failed: Number(data?.failed || 0),
  };
}

const FALLBACK_CREDENTIALS: ShopifyCredentialsStatus = {
  d1Bound: false,
  encryptionEnabled: false,
  source: 'none',
  storeUrl: 'uratex-philippines.myshopify.com',
  apiVersion: '2025-01',
  clientId: '',
  hasClientSecret: false,
  clientSecretLast4: '',
  hasAccessToken: false,
  tokenPrefix: '',
  tokenLast4: '',
  tokenScope: '',
  tokenExpiresIn: null,
  tokenExpiresAt: null,
  tokenGeneratedAt: null,
  updatedAt: null,
};

export async function fetchShopifyCredentials(): Promise<ShopifyCredentialsStatus> {
  try {
    const res = await authFetch('/api/shopify/credentials');
    const data = await readJsonSafe<ShopifyCredentialsStatus & { error?: string }>(res);
    if (!res.ok || !data || data.error) {
      return {
        ...FALLBACK_CREDENTIALS,
        message: data?.error || undefined,
      };
    }
    return data;
  } catch {
    return FALLBACK_CREDENTIALS;
  }
}

export async function saveShopifyCredentials(payload: {
  storeUrl: string;
  clientId: string;
  clientSecret?: string;
  apiVersion: string;
}): Promise<ShopifyCredentialsStatus> {
  const res = await authFetch('/api/shopify/credentials', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<ShopifyCredentialsStatus & { error?: string }>(res);
  if (!data) {
    throw new Error('Unable to reach credential storage endpoint. Ensure backend functions are running.');
  }
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Failed to save Shopify credentials.');
  }
  return data;
}

export async function generateShopifyToken(): Promise<ShopifyCredentialsStatus> {
  const res = await authFetch('/api/shopify/credentials/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await readJsonSafe<ShopifyCredentialsStatus & { error?: string }>(res);
  if (!data) {
    throw new Error('Unable to reach token generation endpoint. Ensure backend functions are running.');
  }
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Failed to generate Shopify access token.');
  }
  return data;
}

export async function clearShopifyCredentials(): Promise<ShopifyCredentialsStatus> {
  const res = await authFetch('/api/shopify/credentials', {
    method: 'DELETE',
  });
  const data = await readJsonSafe<ShopifyCredentialsStatus & { error?: string }>(res);
  if (!data) {
    throw new Error('Unable to reach credential storage endpoint.');
  }
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Failed to clear stored Shopify credentials.');
  }
  return data;
}
