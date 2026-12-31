import { AuthEnv, requireAuth } from '../../../_shared/auth';
import { readWebhookStatusMapD1 } from '../../../_shared/securityLog';
import { CfPagesContext, jsonResponse } from '../../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'settings:view');
  if (!auth.ok) return auth.response;

  if (!context.env.DB) {
    return jsonResponse({
      d1Bound: false,
      events: [],
      summary: { total: 0, synced: 0, failed: 0, ignored: 0 },
    });
  }

  try {
    const [rows, statusMap] = await Promise.all([
      context.env.DB.prepare(
        `SELECT id, topic, shopify_domain, order_ref, received_at
         FROM webhook_events
         ORDER BY received_at DESC
         LIMIT 50`
      ).all<{
        id: string;
        topic: string;
        shopify_domain: string;
        order_ref: string;
        received_at: string;
      }>(),
      readWebhookStatusMapD1(context.env.DB),
    ]);

    const events = (Array.isArray(rows.results) ? rows.results : []).map((row) => {
      const overlay = statusMap[row.id];
      const inferredStatus =
        overlay?.status ||
        (row.topic.startsWith('orders/') || row.topic.startsWith('products/') ? 'synced' : 'ignored');
      return {
        id: row.id,
        topic: row.topic,
        shopifyDomain: row.shopify_domain || '',
        orderRef: row.order_ref || '',
        receivedAt: row.received_at,
        status: inferredStatus,
        syncedResource:
          overlay?.syncedResource ||
          (row.topic.startsWith('orders/')
            ? 'order'
            : row.topic.startsWith('products/')
            ? 'product'
            : 'event'),
        errorMessage: overlay?.errorMessage || undefined,
        retryCount: overlay?.retryCount ?? 0,
        lastRetriedAt: overlay?.lastRetriedAt || undefined,
      };
    });

    const summary = events.reduce(
      (acc, ev) => {
        acc.total += 1;
        if (ev.status === 'failed') acc.failed += 1;
        else if (ev.status === 'synced') acc.synced += 1;
        else acc.ignored += 1;
        return acc;
      },
      { total: 0, synced: 0, failed: 0, ignored: 0 }
    );

    return jsonResponse({ d1Bound: true, events, summary });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unable to load webhook retry log.' },
      500
    );
  }
};
