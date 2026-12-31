import {
  buildTableUpsertStatements,
  INVENTORY_TABLE_SPEC,
  ORDERS_TABLE_SPEC,
  runStatementsInBatches,
} from '../../_shared/d1Tables';
import {
  extractClientMeta,
  recordSecurityEventSafe,
  upsertWebhookStatusD1,
} from '../../_shared/securityLog';
import {
  CfPagesContext,
  getShopifyConfig,
  jsonResponse,
  normalizeShopifyOrder,
  normalizeShopifyProductVariants,
  verifyShopifyHmac,
} from '../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext) => {
  const config = getShopifyConfig(context.env);
  const meta = extractClientMeta(context.request);
  const rawBody = await context.request.text();
  const topic = (context.request.headers.get('X-Shopify-Topic') || 'unknown').slice(0, 80);
  const shopDomain = (context.request.headers.get('X-Shopify-Shop-Domain') || '').slice(0, 120);
  const hmacHeader = context.request.headers.get('X-Shopify-Hmac-Sha256') || '';

  if (config.webhookSecret) {
    const valid = await verifyShopifyHmac(rawBody, hmacHeader, config.webhookSecret);
    if (!valid) {
      await recordSecurityEventSafe(context.env.DB, {
        traffic: {
          type: 'webhook_rejected',
          ip: meta.ip,
          country: meta.country,
          city: meta.city,
          method: meta.method,
          path: meta.path,
          status: 401,
          actor: shopDomain || 'shopify-webhook',
          message: `Rejected webhook "${topic}" due to invalid HMAC signature.`,
          userAgent: meta.userAgent,
          referer: meta.referer,
        },
        audit: {
          category: 'shopify',
          severity: 'critical',
          actor: shopDomain || meta.ip,
          ip: meta.ip,
          action: 'Invalid webhook HMAC rejected',
          detail: `Topic "${topic}" failed HMAC-SHA256 verification.`,
        },
      });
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
  let syncedResource: 'order' | 'product' | 'event' = 'event';
  let status: 'synced' | 'failed' | 'ignored' = 'ignored';
  let errorMessage = '';

  if (context.env.DB) {
    const db = context.env.DB;
    await db
      .prepare(
        `INSERT INTO webhook_events (id, topic, shopify_domain, order_ref, payload_json, received_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(eventId, topic, shopDomain, orderRef, rawBody.slice(0, 12000), receivedAt)
      .run();

    // Auto-update relational D1 tables for live order and product webhook events
    try {
      if (topic.startsWith('orders/')) {
        const normalizedOrder = normalizeShopifyOrder(parsed);
        const stmts = buildTableUpsertStatements(db, ORDERS_TABLE_SPEC, [normalizedOrder], receivedAt);
        await runStatementsInBatches(db, stmts);
        syncedResource = 'order';
        status = 'synced';
      } else if (topic.startsWith('products/')) {
        const normalizedVariants = normalizeShopifyProductVariants(parsed);
        if (normalizedVariants.length > 0) {
          const stmts = buildTableUpsertStatements(
            db,
            INVENTORY_TABLE_SPEC,
            normalizedVariants,
            receivedAt
          );
          await runStatementsInBatches(db, stmts);
          syncedResource = 'product';
          status = 'synced';
        }
      }
    } catch (err) {
      // Keep webhook HTTP 200 so Shopify doesn't retry-storm once event is durably logged
      syncedResource = 'event';
      status = 'failed';
      errorMessage = (err instanceof Error ? err.message : 'Failed to sync webhook into D1 table.').slice(0, 240);
    }

    try {
      await upsertWebhookStatusD1(db, eventId, {
        status,
        syncedResource,
        ...(errorMessage ? { errorMessage } : {}),
        retryCount: 0,
      });
    } catch {
      // Non-blocking
    }

    await recordSecurityEventSafe(db, {
      traffic: {
        type: status === 'failed' ? 'webhook_rejected' : 'webhook_ok',
        ip: meta.ip,
        country: meta.country,
        city: meta.city,
        method: meta.method,
        path: meta.path,
        status: status === 'failed' ? 500 : 200,
        actor: shopDomain || 'shopify',
        message:
          status === 'failed'
            ? `Webhook "${topic}" logged but failed to sync (${errorMessage}).`
            : `Received verified Shopify webhook "${topic}"${orderRef ? ` for ${orderRef}` : ''}${syncedResource !== 'event' ? ` (synced ${syncedResource})` : ''}.`,
        userAgent: meta.userAgent,
        referer: meta.referer,
      },
      audit: {
        category: 'shopify',
        severity: status === 'failed' ? 'warning' : 'info',
        actor: shopDomain || 'shopify-webhook',
        ip: meta.ip,
        action: status === 'failed' ? `Webhook sync failed (${topic})` : `Webhook ${topic}`,
        detail:
          status === 'failed'
            ? `Ref ${orderRef || 'n/a'} · error=${errorMessage}`
            : `Ref ${orderRef || 'n/a'} · synced=${syncedResource}`,
      },
    });
  }

  return jsonResponse({
    accepted: true,
    id: eventId,
    topic,
    orderRef,
    status,
    syncedResource,
    errorMessage: errorMessage || undefined,
    persistedToD1: Boolean(context.env.DB),
    receivedAt,
  });
};
