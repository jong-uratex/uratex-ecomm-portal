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

  if (!config.hasToken) {
    await recordSecurityEventSafe(context.env.DB, {
      audit: {
        category: 'shopify',
        severity: 'info',
        actor: `${auth.user.fullName} (${auth.user.email})`,
        ip: meta.ip,
        action: 'Order marked fulfilled',
        detail: hasTracking
          ? `Order ${orderId} · tracking ${fulfillment.trackingNumber} via ${fulfillment.courier} (workspace)`
          : `Order ${orderId} marked fulfilled without tracking number (workspace)`,
      },
    });
    return jsonResponse({
      live: false,
      fulfilled: true,
      fulfillmentStatus: 'Fulfilled',
      orderId,
      ...fulfillment,
      message: hasTracking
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
    (foRes.data as { fulfillment_orders?: Array<{ id?: number; status?: string }> })?.fulfillment_orders ||
    [];
  const openFo = fulfillmentOrders.find((f) => f.status === 'open' || f.status === 'in_progress');

  if (!openFo?.id) {
    return jsonResponse(
      { live: false, error: 'No open Shopify fulfillment order found for this order.' },
      409
    );
  }

  const fulfillmentPayload: Record<string, unknown> = {
    line_items_by_fulfillment_order: [{ fulfillment_order_id: openFo.id }],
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
      action: 'Order marked fulfilled',
      detail: hasTracking
        ? `Order ${orderId} · tracking ${fulfillment.trackingNumber} via ${fulfillment.courier} (Shopify synced)`
        : `Order ${orderId} marked fulfilled on Shopify without tracking number`,
    },
  });

  return jsonResponse({
    live: true,
    fulfilled: true,
    fulfillmentStatus: 'Fulfilled',
    orderId,
    ...fulfillment,
    message: hasTracking
      ? `Fulfillment created on Shopify with tracking ${fulfillment.trackingNumber}.`
      : 'Order marked as fulfilled on Shopify.',
  });
};
