import { requireAuth } from '../../../../_shared/auth';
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
  if (!fulfillment.trackingNumber) {
    return jsonResponse({ error: 'Tracking number is required to create a fulfillment.' }, 400);
  }

  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      fulfilled: true,
      orderId,
      ...fulfillment,
      message: `Fulfillment ${fulfillment.trackingNumber} recorded in workspace.`,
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

  const createRes = await shopifyRequest(config, '/fulfillments.json', {
    method: 'POST',
    body: JSON.stringify({
      fulfillment: {
        line_items_by_fulfillment_order: [{ fulfillment_order_id: openFo.id }],
        tracking_info: {
          company: fulfillment.courier,
          number: fulfillment.trackingNumber,
          url: fulfillment.trackingUrl || undefined,
        },
        notify_customer: fulfillment.notifyCustomer,
      },
    }),
  });

  if (!createRes.ok) {
    return jsonResponse(
      { live: false, error: createRes.error || 'Failed to create Shopify fulfillment.' },
      502
    );
  }

  return jsonResponse({
    live: true,
    fulfilled: true,
    orderId,
    ...fulfillment,
    message: `Fulfillment created on Shopify with tracking ${fulfillment.trackingNumber}.`,
  });
};
