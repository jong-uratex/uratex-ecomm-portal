import { Order, ShopifyStatusResponse } from '../types/portal';

export async function fetchShopifyStatus(): Promise<ShopifyStatusResponse> {
  try {
    const res = await fetch('/api/shopify/status');
    const data = (await res.json()) as ShopifyStatusResponse;
    return data;
  } catch {
    return {
      configured: false,
      connected: false,
      mode: 'local-workspace',
      storeDomain: 'uratex-philippines.myshopify.com',
      apiVersion: '2025-01',
      message: 'Backend proxy unavailable. Continuing in local workspace mode.',
    };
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
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || data?.message || 'Sync request failed');
  }
  return data;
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
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to update order on Shopify');
  }
  return data;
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
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to cancel order on Shopify');
  }
  return data;
}
