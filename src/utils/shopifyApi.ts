import {
  Order,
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

export async function fetchWorkspaceD1(): Promise<{
  d1Bound: boolean;
  updatedAt?: string;
  state: Partial<PortalState> | null;
  webhookEvents: WebhookEventSummary[];
}> {
  try {
    const res = await authFetch('/api/workspace');
    const data = await readJsonSafe<{
      d1Bound?: boolean;
      updatedAt?: string;
      state?: Partial<PortalState> | null;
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
    };
  } catch {
    return { d1Bound: false, state: null, webhookEvents: [] };
  }
}

export async function saveWorkspaceD1(state: PortalState): Promise<{
  d1Bound: boolean;
  saved: boolean;
  updatedAt?: string;
}> {
  try {
    const res = await authFetch('/api/workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }),
    });
    const data = await readJsonSafe<{ d1Bound?: boolean; saved?: boolean; updatedAt?: string }>(res);
    return {
      d1Bound: Boolean(data?.d1Bound),
      saved: Boolean(data?.saved),
      updatedAt: data?.updatedAt,
    };
  } catch {
    return { d1Bound: false, saved: false };
  }
}

export async function triggerShopifySync(): Promise<{
  live: boolean;
  message: string;
  syncedAt?: string;
  ordersCount?: number;
  productsCount?: number;
  orders?: Partial<Order>[];
}> {
  const res = await authFetch('/api/shopify/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await readJsonSafe<{
    live?: boolean;
    message?: string;
    error?: string;
    syncedAt?: string;
    ordersCount?: number;
    productsCount?: number;
    orders?: Partial<Order>[];
  }>(res);

  if (!data) {
    return {
      live: false,
      syncedAt: new Date().toISOString(),
      message:
        'Static hosting mode active. Deploy with Cloudflare Pages Functions and set SHOPIFY_ADMIN_ACCESS_TOKEN for live sync.',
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
    orders: data.orders,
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
  payload: { note?: string; tags?: string[]; shippingAddress?: string }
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

export async function fulfillShopifyOrder(
  shopifyOrderId: string,
  payload: { courier: string; trackingNumber: string; trackingUrl?: string; notifyCustomer?: boolean }
): Promise<{
  live: boolean;
  fulfilled: boolean;
  courier: string;
  trackingNumber: string;
  trackingUrl?: string;
  message: string;
}> {
  const res = await authFetch(`/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}/fulfill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<{
    live?: boolean;
    fulfilled?: boolean;
    courier?: string;
    trackingNumber?: string;
    trackingUrl?: string;
    message?: string;
    error?: string;
  }>(res);
  if (!data) {
    return {
      live: false,
      fulfilled: true,
      courier: payload.courier,
      trackingNumber: payload.trackingNumber,
      trackingUrl: payload.trackingUrl,
      message: `Fulfillment ${payload.trackingNumber} saved locally in workspace.`,
    };
  }
  if (!res.ok) {
    throw new Error(data.error || 'Failed to create fulfillment on Shopify.');
  }
  return {
    live: Boolean(data.live),
    fulfilled: Boolean(data.fulfilled),
    courier: data.courier || payload.courier,
    trackingNumber: data.trackingNumber || payload.trackingNumber,
    trackingUrl: data.trackingUrl || payload.trackingUrl,
    message: data.message || 'Fulfillment created.',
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
