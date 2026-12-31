import { AuthEnv, requireAuth } from '../../../_shared/auth';
import {
  buildTableUpsertStatements,
  INVENTORY_TABLE_SPEC,
  ORDERS_TABLE_SPEC,
  runStatementsInBatches,
} from '../../../_shared/d1Tables';
import {
  extractClientMeta,
  readWebhookStatusMapD1,
  recordSecurityEventSafe,
  upsertWebhookStatusD1,
} from '../../../_shared/securityLog';
import {
  CfPagesContext,
  D1Database,
  jsonResponse,
  normalizeShopifyOrder,
  normalizeShopifyProductVariants,
} from '../../../_shared/shopify';

async function retrySingleWebhook(
  db: D1Database,
  row: { id: string; topic: string; payload_json: string },
  previousRetryCount: number
): Promise<{
  id: string;
  status: 'synced' | 'failed' | 'ignored';
  syncedResource: 'order' | 'product' | 'event';
  errorMessage?: string;
  retryCount: number;
  lastRetriedAt: string;
}> {
  const nowIso = new Date().toISOString();
  const nextRetry = previousRetryCount + 1;
  let status: 'synced' | 'failed' | 'ignored' = 'ignored';
  let syncedResource: 'order' | 'product' | 'event' = 'event';
  let errorMessage = '';

  try {
    const parsed = JSON.parse(row.payload_json) as Record<string, unknown>;
    if (row.topic.startsWith('orders/')) {
      const order = normalizeShopifyOrder(parsed);
      const stmts = buildTableUpsertStatements(db, ORDERS_TABLE_SPEC, [order], nowIso);
      await runStatementsInBatches(db, stmts);
      syncedResource = 'order';
      status = 'synced';
    } else if (row.topic.startsWith('products/')) {
      const variants = normalizeShopifyProductVariants(parsed);
      if (variants.length > 0) {
        const stmts = buildTableUpsertStatements(db, INVENTORY_TABLE_SPEC, variants, nowIso);
        await runStatementsInBatches(db, stmts);
        syncedResource = 'product';
        status = 'synced';
      }
    }
  } catch (err) {
    status = 'failed';
    errorMessage = (err instanceof Error ? err.message : 'Retry failed during D1 upsert.').slice(
      0,
      240
    );
  }

  await upsertWebhookStatusD1(db, row.id, {
    status,
    syncedResource,
    ...(errorMessage ? { errorMessage } : {}),
    retryCount: nextRetry,
    lastRetriedAt: nowIso,
  });

  return {
    id: row.id,
    status,
    syncedResource,
    ...(errorMessage ? { errorMessage } : {}),
    retryCount: nextRetry,
    lastRetriedAt: nowIso,
  };
}

export const onRequestPost = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'shopify:credentials');
  if (!auth.ok) return auth.response;

  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  let body: { id?: unknown; retryAllFailed?: unknown } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const meta = extractClientMeta(context.request);
  const statusMap = await readWebhookStatusMapD1(context.env.DB);
  const targetIds: string[] = [];

  if (body.retryAllFailed === true) {
    for (const [id, info] of Object.entries(statusMap)) {
      if (info.status === 'failed') targetIds.push(id);
    }
    if (targetIds.length === 0) {
      return jsonResponse({ ok: true, retried: 0, succeeded: 0, failed: 0, results: [] });
    }
  } else if (typeof body.id === 'string' && body.id.trim()) {
    targetIds.push(body.id.trim().slice(0, 80));
  } else {
    return jsonResponse({ error: 'Specify a webhook event id or retryAllFailed: true.' }, 400);
  }

  const results = [];
  for (const id of targetIds.slice(0, 25)) {
    const row = await context.env.DB.prepare(
      'SELECT id, topic, payload_json FROM webhook_events WHERE id = ?'
    )
      .bind(id)
      .first<{ id: string; topic: string; payload_json: string }>();
    if (!row) continue;
    const prevCount = statusMap[id]?.retryCount ?? 0;
    results.push(await retrySingleWebhook(context.env.DB, row, prevCount));
  }

  const succeeded = results.filter((r) => r.status === 'synced').length;
  const failed = results.filter((r) => r.status === 'failed').length;

  await recordSecurityEventSafe(context.env.DB, {
    audit: {
      category: 'shopify',
      severity: failed > 0 ? 'warning' : 'info',
      actor: auth.user.email,
      ip: meta.ip,
      action: body.retryAllFailed ? 'Retried failed webhooks' : `Retried webhook ${targetIds[0]}`,
      detail: `Retried=${results.length}, synced=${succeeded}, failed=${failed}.`,
    },
  });

  return jsonResponse({ ok: true, retried: results.length, succeeded, failed, results });
};
