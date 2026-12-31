import { requireAuth } from '../../../../_shared/auth';
import { extractClientMeta, recordSecurityEventSafe } from '../../../../_shared/securityLog';
import {
  CfPagesContext,
  jsonResponse,
  resolveShopifyConfig,
  SAFE_ORDER_ID_REGEX,
  sanitizeFulfillmentBody,
  shopifyRequest,
} from '../../../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'orders:fulfill');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  const meta = extractClientMeta(context.request);
  const rawParam = context.params.orderId;
  const orderId = (Array.isArray(rawParam) ? rawParam[0] : rawParam || '').trim();

  if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
    return jsonResponse({ error: 'Invalid order ID format.' }, 400);
  }

  let rawBody: unknown = {};
  try {
    rawBody = await context.request.json();
  } catch {
    rawBody = {};
  }

  const fulfillment = sanitizeFulfillmentBody(rawBody);
  const hasTracking = Boolean(fulfillment.trackingNumber);
  const isPartialRequest = Boolean(fulfillment.lineItems && fulfillment.lineItems.length > 0);
  const requestedQtyTotal = isPartialRequest
    ? fulfillment.lineItems!.reduce((sum, li) => sum + li.quantity, 0)
    : 0;

  if (!config.hasToken) {
    await recordSecurityEventSafe(context.env.DB, {
      audit: {
        category: 'shopify',
        severity: 'info',
        actor: `${auth.user.fullName} (${auth.user.email})`,
        ip: meta.ip,
        action: isPartialRequest ? 'Order partially fulfilled' : 'Order marked fulfilled',
        detail: isPartialRequest
          ? `Order ${orderId} · ${requestedQtyTotal} item(s) shipped${hasTracking ? ` · tracking ${fulfillment.trackingNumber}` : ''} (workspace)`
          : hasTracking
          ? `Order ${orderId} · tracking ${fulfillment.trackingNumber} via ${fulfillment.courier} (workspace)`
          : `Order ${orderId} marked fulfilled without tracking number (workspace)`,
      },
    });
    return jsonResponse({
      live: false,
      fulfilled: true,
      fulfillmentStatus: isPartialRequest ? 'Partially fulfilled' : 'Fulfilled',
      orderId,
      ...fulfillment,
      message: isPartialRequest
        ? `Recorded partial fulfillment (${requestedQtyTotal} item(s)) in workspace.`
        : hasTracking
        ? `Fulfillment ${fulfillment.trackingNumber} recorded in workspace.`
        : 'Order marked as fulfilled in workspace.',
    });
  }

  // Fetch open fulfillment orders for the order (Shopify modern FulfillmentOrder API)
  const foRes = await shopifyRequest(
    config,
    `/orders/${encodeURIComponent(orderId)}/fulfillment_orders.json`
  );
  const fulfillmentOrders =
    (
      foRes.data as {
        fulfillment_orders?: Array<{
          id?: number;
          status?: string;
          line_items?: Array<{ id?: number; fulfillable_quantity?: number; sku?: string }>;
        }>;
      }
    )?.fulfillment_orders || [];
  const openFo = fulfillmentOrders.find((f) => f.status === 'open' || f.status === 'in_progress');

  if (!openFo?.id) {
    return jsonResponse(
      { live: false, error: 'No open Shopify fulfillment order found for this order.' },
      409
    );
  }

  let foLineItems: Array<{ id: number; quantity: number }> | undefined;
  let resultStatus: 'Fulfilled' | 'Partially fulfilled' = 'Fulfilled';
  if (isPartialRequest && Array.isArray(openFo.line_items)) {
    const qtyBySku = new Map<string, number>();
    for (const item of fulfillment.lineItems!) {
      qtyBySku.set(item.sku.toLowerCase(), (qtyBySku.get(item.sku.toLowerCase()) || 0) + item.quantity);
    }
    const matched: Array<{ id: number; quantity: number }> = [];
    let remainingAfter = 0;
    for (const foItem of openFo.line_items) {
      const fulfillable = Math.max(0, Number(foItem.fulfillable_quantity || 0));
      if (!foItem.id || fulfillable <= 0) continue;
      const skuKey = String(foItem.sku || '').toLowerCase();
      const want = qtyBySku.get(skuKey) || 0;
      const take = Math.min(fulfillable, want);
      if (take > 0) {
        matched.push({ id: foItem.id, quantity: take });
        qtyBySku.set(skuKey, want - take);
      }
      remainingAfter += fulfillable - take;
    }
    if (matched.length > 0) {
      foLineItems = matched;
      if (remainingAfter > 0) resultStatus = 'Partially fulfilled';
    }
  }

  const fulfillmentPayload: Record<string, unknown> = {
    line_items_by_fulfillment_order: [
      foLineItems
        ? { fulfillment_order_id: openFo.id, fulfillment_order_line_items: foLineItems }
        : { fulfillment_order_id: openFo.id },
    ],
    notify_customer: fulfillment.notifyCustomer,
  };
  if (hasTracking) {
    fulfillmentPayload.tracking_info = {
      company: fulfillment.courier,
      number: fulfillment.trackingNumber,
      url: fulfillment.trackingUrl || undefined,
    };
  }

  const createRes = await shopifyRequest(config, '/fulfillments.json', {
    method: 'POST',
    body: JSON.stringify({ fulfillment: fulfillmentPayload }),
  });

  if (!createRes.ok) {
    return jsonResponse(
      { live: false, error: createRes.error || 'Failed to create Shopify fulfillment.' },
      502
    );
  }

  await recordSecurityEventSafe(context.env.DB, {
    audit: {
      category: 'shopify',
      severity: 'info',
      actor: `${auth.user.fullName} (${auth.user.email})`,
      ip: meta.ip,
      action: resultStatus === 'Partially fulfilled' ? 'Order partially fulfilled' : 'Order marked fulfilled',
      detail: hasTracking
        ? `Order ${orderId} · ${resultStatus} · tracking ${fulfillment.trackingNumber} via ${fulfillment.courier} (Shopify synced)`
        : `Order ${orderId} · ${resultStatus} on Shopify without tracking number`,
    },
  });

  return jsonResponse({
    live: true,
    fulfilled: true,
    fulfillmentStatus: resultStatus,
    orderId,
    ...fulfillment,
    message:
      resultStatus === 'Partially fulfilled'
        ? `Partial fulfillment created on Shopify (${requestedQtyTotal} item(s)).`
        : hasTracking
        ? `Fulfillment created on Shopify with tracking ${fulfillment.trackingNumber}.`
        : 'Order marked as fulfilled on Shopify.',
  });
};
