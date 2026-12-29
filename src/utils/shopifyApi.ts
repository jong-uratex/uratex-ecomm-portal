import { Order, ShopifyStatusResponse } from '../types/portal';

const FALLBACK_STATUS: ShopifyStatusResponse = {
  configured: false,
  connected: false,
  mode: 'local-workspace',
  storeDomain: 'uratex-philippines.myshopify.com',
  apiVersion: '2025-01',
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
    const res = await fetch('/api/shopify/status');
    const data = await readJsonSafe<ShopifyStatusResponse>(res);
    return data || FALLBACK_STATUS;
  } catch {
    return FALLBACK_STATUS;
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
  const res = await fetch('/api/shopify/sync', {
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

export async function patchShopifyOrder(
  shopifyOrderId: string,
  payload: { note?: string; tags?: string[]; shippingAddress?: string }
): Promise<{ live: boolean; updated: boolean; message: string }> {
  const res = await fetch(`/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}`, {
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
  const res = await fetch(`/api/shopify/orders/${encodeURIComponent(shopifyOrderId)}/cancel`, {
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
