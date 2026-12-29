import {
  CfPagesContext,
  getShopifyConfig,
  jsonResponse,
  verifyShopifyHmac,
} from '../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext) => {
  const config = getShopifyConfig(context.env);
  const rawBody = await context.request.text();
  const topic = (context.request.headers.get('X-Shopify-Topic') || 'unknown').slice(0, 80);
  const shopDomain = (context.request.headers.get('X-Shopify-Shop-Domain') || '').slice(0, 120);
  const hmacHeader = context.request.headers.get('X-Shopify-Hmac-Sha256') || '';

  if (config.webhookSecret) {
    const valid = await verifyShopifyHmac(rawBody, hmacHeader, config.webhookSecret);
    if (!valid) {
      return jsonResponse({ error: 'Invalid webhook HMAC signature.' }, 401);
    }
  } else {
    return jsonResponse(
      {
        error:
          'SHOPIFY_WEBHOOK_SECRET is not configured. Configure it in Cloudflare Pages Secrets to accept live webhooks.',
      },
      503
    );
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON webhook body.' }, 400);
  }

  const orderRef = String(parsed.name || parsed.order_id || parsed.id || '').slice(0, 64);
  const eventId = `wh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const receivedAt = new Date().toISOString();

  if (context.env.DB) {
    await context.env.DB.prepare(
      `INSERT INTO webhook_events (id, topic, shopify_domain, order_ref, payload_json, received_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(eventId, topic, shopDomain, orderRef, rawBody.slice(0, 12000), receivedAt)
      .run();
  }

  return jsonResponse({
    accepted: true,
    id: eventId,
    topic,
    orderRef,
    persistedToD1: Boolean(context.env.DB),
    receivedAt,
  });
};
