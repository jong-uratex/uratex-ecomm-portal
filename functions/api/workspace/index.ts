import { requireAuth } from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

const WORKSPACE_ROW_ID = 'primary';
const ORDER_CHUNK_PREFIX = 'orders_chunk_';
const INLINE_ORDER_THRESHOLD = 100;
const ORDERS_PER_CHUNK = 100;
const MAX_CHUNKS = 100; // Up to 10,000 orders safely inside existing table

export const onRequestGet = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'workspace:read');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({
      d1Bound: false,
      state: null,
      message: 'Cloudflare D1 binding (DB) is not configured. Using browser local workspace mode.',
    });
  }

  try {
    const row = await context.env.DB.prepare(
      'SELECT state_json, updated_at FROM workspace_snapshots WHERE id = ?'
    )
      .bind(WORKSPACE_ROW_ID)
      .first<{ state_json: string; updated_at: string }>();

    if (!row) {
      return jsonResponse({
        d1Bound: true,
        state: null,
        message: 'D1 connected; workspace not initialized yet.',
      });
    }

    const parsed = JSON.parse(row.state_json) as Record<string, unknown>;
    const chunkCount =
      typeof parsed._ordersChunkCount === 'number' ? parsed._ordersChunkCount : 0;

    if (chunkCount > 0 || (Array.isArray(parsed.orders) && parsed.orders.length === 0)) {
      const chunkRows = await context.env.DB.prepare(
        "SELECT id, state_json FROM workspace_snapshots WHERE id LIKE 'orders_chunk_%'"
      ).all<{ id: string; state_json: string }>();

      const ordered = (chunkRows.results || [])
        .map((r) => ({
          idx: Number(String(r.id || '').replace(ORDER_CHUNK_PREFIX, '')),
          json: r.state_json,
        }))
        .filter((r) => Number.isFinite(r.idx) && r.idx >= 0)
        .sort((a, b) => a.idx - b.idx);

      if (ordered.length > 0) {
        const mergedOrders: unknown[] = [];
        for (const chunk of ordered) {
          const list = JSON.parse(chunk.json) as unknown;
          if (Array.isArray(list)) mergedOrders.push(...list);
        }
        parsed.orders = mergedOrders;
      }
      delete parsed._ordersChunkCount;
    }

    const webhookRows = await context.env.DB.prepare(
      'SELECT id, topic, shopify_domain, order_ref, received_at FROM webhook_events ORDER BY received_at DESC LIMIT 20'
    ).all();

    return jsonResponse({
      d1Bound: true,
      updatedAt: row.updated_at,
      state: parsed,
      webhookEvents: webhookRows.results || [],
    });
  } catch (err) {
    return jsonResponse(
      {
        d1Bound: true,
        error: err instanceof Error ? err.message : 'Unable to read from Cloudflare D1.',
      },
      500
    );
  }
};

export const onRequestPut = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'workspace:write');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({
      d1Bound: false,
      saved: false,
      message: 'Cloudflare D1 binding (DB) is not configured.',
    });
  }

  try {
    const body = (await context.request.json()) as { state?: unknown };
    if (!body || typeof body.state !== 'object' || body.state === null) {
      return jsonResponse({ error: 'Invalid workspace payload.' }, 400);
    }

    const state = { ...(body.state as Record<string, unknown>) };
    const orders = Array.isArray(state.orders) ? state.orders : [];
    const nowIso = new Date().toISOString();

    const upsertSql = `INSERT INTO workspace_snapshots (id, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`;

    const statements = [];
    let chunkCount = 0;
    let savedOrdersCount = orders.length;

    if (orders.length > INLINE_ORDER_THRESHOLD) {
      const cappedOrders = orders.slice(0, MAX_CHUNKS * ORDERS_PER_CHUNK);
      savedOrdersCount = cappedOrders.length;
      const chunks: unknown[][] = [];
      for (let i = 0; i < cappedOrders.length; i += ORDERS_PER_CHUNK) {
        chunks.push(cappedOrders.slice(i, i + ORDERS_PER_CHUNK));
      }
      chunkCount = chunks.length;

      for (let i = 0; i < chunks.length; i += 1) {
        const chunkSerialized = JSON.stringify(chunks[i]);
        if (chunkSerialized.length > 900_000) {
          return jsonResponse({ error: `Order chunk ${i} exceeds maximum safe D1 row size.` }, 413);
        }
        statements.push(
          context.env.DB.prepare(upsertSql).bind(`${ORDER_CHUNK_PREFIX}${i}`, chunkSerialized, nowIso)
        );
      }

      state.orders = [];
      state._ordersChunkCount = chunkCount;
    } else {
      delete state._ordersChunkCount;
    }

    const serialized = JSON.stringify(state);
    if (serialized.length > 900_000) {
      return jsonResponse({ error: 'Workspace core snapshot exceeds maximum safe D1 row size.' }, 413);
    }

    statements.push(
      context.env.DB.prepare(upsertSql).bind(WORKSPACE_ROW_ID, serialized, nowIso)
    );

    if (typeof context.env.DB.batch === 'function') {
      await context.env.DB.batch(statements);
    } else {
      for (const stmt of statements) {
        await stmt.run();
      }
    }

    // Clean up any stale trailing order chunks
    const existingChunks = await context.env.DB.prepare(
      "SELECT id FROM workspace_snapshots WHERE id LIKE 'orders_chunk_%'"
    ).all<{ id: string }>();

    const deleteStmts = [];
    for (const row of existingChunks.results || []) {
      const idx = Number(String(row.id || '').replace(ORDER_CHUNK_PREFIX, ''));
      if (!Number.isFinite(idx) || idx >= chunkCount) {
        deleteStmts.push(
          context.env.DB.prepare('DELETE FROM workspace_snapshots WHERE id = ?').bind(row.id)
        );
      }
    }
    if (deleteStmts.length > 0) {
      if (typeof context.env.DB.batch === 'function') {
        await context.env.DB.batch(deleteStmts);
      } else {
        for (const stmt of deleteStmts) {
          await stmt.run();
        }
      }
    }

    return jsonResponse({
      d1Bound: true,
      saved: true,
      ordersChunkCount: chunkCount,
      savedOrdersCount,
      updatedAt: nowIso,
    });
  } catch (err) {
    return jsonResponse(
      {
        d1Bound: true,
        saved: false,
        error: err instanceof Error ? err.message : 'Failed to save workspace to D1.',
      },
      500
    );
  }
};
