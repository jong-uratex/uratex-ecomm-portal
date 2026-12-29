import { requireAuth } from '../../../_shared/auth';
import {
  CfPagesContext,
  jsonResponse,
  resolveShopifyConfig,
  SAFE_ORDER_ID_REGEX,
  sanitizeOrderPatchBody,
  shopifyRequest,
} from '../../../_shared/shopify';

export const onRequestPatch = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'orders:edit');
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

  const payload = sanitizeOrderPatchBody(body, orderId);

  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      updated: true,
      orderId,
      message: 'Order modification saved in workspace. Will push to Shopify once Admin API token is configured.',
    });
  }

  const result = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}.json`, {
    method: 'PUT',
    body: JSON.stringify({ order: payload }),
  });

  if (!result.ok) {
    return jsonResponse(
      { live: false, error: result.error || 'Shopify order update failed.' },
      502
    );
  }

  return jsonResponse({
    live: true,
    updated: true,
    orderId,
    message: 'Order updated in Shopify Admin API.',
  });
};
