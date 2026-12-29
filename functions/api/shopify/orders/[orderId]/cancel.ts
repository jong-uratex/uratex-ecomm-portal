import { requireAuth } from '../../../../_shared/auth';
import {
  CfPagesContext,
  jsonResponse,
  resolveShopifyConfig,
  SAFE_ORDER_ID_REGEX,
  sanitizeCancelBody,
  shopifyRequest,
} from '../../../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'orders:cancel');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  const rawParam = context.params.orderId;
  const orderId = (Array.isArray(rawParam) ? rawParam[0] : rawParam || '').trim();

  if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
    return jsonResponse({ error: 'Invalid order ID format.' }, 400);
  }

  let body: unknown = {};
  try {
    body = await context.request.json();
  } catch {
    body = {};
  }

  const { reason, restock } = sanitizeCancelBody(body);

  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      cancelled: true,
      orderId,
      reason,
      restock,
      message: 'Order cancellation recorded in workspace.',
    });
  }

  const result = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}/cancel.json`, {
    method: 'POST',
    body: JSON.stringify({
      reason,
      email: true,
      restock,
    }),
  });

  if (!result.ok) {
    return jsonResponse(
      { live: false, error: result.error || 'Shopify order cancellation failed.' },
      502
    );
  }

  return jsonResponse({
    live: true,
    cancelled: true,
    orderId,
    reason,
    restock,
    message: 'Order cancelled in Shopify Admin API.',
  });
};
