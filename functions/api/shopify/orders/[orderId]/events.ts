import { requireAuth } from '../../../../_shared/auth';
import {
  CfPagesContext,
  jsonResponse,
  normalizeShopifyOrderEvent,
  resolveShopifyConfig,
  SAFE_ORDER_ID_REGEX,
  shopifyRequest,
} from '../../../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'workspace:read');
  if (!auth.ok) return auth.response;

  const rawParam = context.params.orderId;
  const orderId = (Array.isArray(rawParam) ? rawParam[0] : rawParam || '').trim();
  if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
    return jsonResponse({ error: 'Invalid order ID format.' }, 400);
  }

  const config = await resolveShopifyConfig(context.env);
  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      orderId,
      events: [],
      message: 'Connect Shopify Admin API to pull live order timeline events.',
    });
  }

  const result = await shopifyRequest(
    config,
    `/orders/${encodeURIComponent(orderId)}/events.json?limit=100`
  );

  if (!result.ok) {
    return jsonResponse(
      {
        live: false,
        orderId,
        events: [],
        error: result.error || 'Unable to load Shopify order timeline events.',
      },
      result.status >= 400 && result.status < 500 ? result.status : 502
    );
  }

  const rawEvents = (result.data as { events?: Record<string, unknown>[] })?.events || [];
  const events = rawEvents.map((ev) => normalizeShopifyOrderEvent(ev));

  return jsonResponse({
    live: true,
    orderId,
    events,
  });
};
