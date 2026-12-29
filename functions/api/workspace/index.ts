import { requireAuth } from '../../_shared/auth';
import { CfPagesContext, D1Database, D1PreparedStatement, jsonResponse } from '../../_shared/shopify';
import {
  chunkRecordsByJsonBytes,
  DEFAULT_MAX_CHUNK_BYTES,
  findStaleChunkIds,
  INLINE_INVENTORY_BYTES_THRESHOLD,
  INLINE_ORDER_BYTES_THRESHOLD,
  INVENTORY_CHUNK_PREFIX,
  MAX_INVENTORY_CHUNKS,
  MAX_ORDER_CHUNKS,
  mergeChunkRows,
  ORDER_CHUNK_PREFIX,
  WORKSPACE_ROW_ID,
} from '../../_shared/workspaceChunks';

const D1_BATCH_SIZE = 8;

async function runStatementsInBatches(
  db: D1Database,
  statements: D1PreparedStatement[]
): Promise<void> {
  if (statements.length === 0) return;
  if (typeof db.batch === 'function') {
    for (let i = 0; i < statements.length; i += D1_BATCH_SIZE) {
      await db.batch(statements.slice(i, i + D1_BATCH_SIZE));
    }
    return;
  }
  for (const stmt of statements) {
    await stmt.run();
  }
}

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
    const orderChunkCount =
      typeof parsed._ordersChunkCount === 'number' ? parsed._ordersChunkCount : 0;
    const inventoryChunkCount =
      typeof parsed._inventoryChunkCount === 'number' ? parsed._inventoryChunkCount : 0;

    if (orderChunkCount > 0 || (Array.isArray(parsed.orders) && parsed.orders.length === 0)) {
      const chunkRows = await context.env.DB.prepare(
        "SELECT id, state_json FROM workspace_snapshots WHERE id LIKE 'orders_chunk_%'"
      ).all<{ id: string; state_json: string }>();
      const mergedOrders = mergeChunkRows(chunkRows.results || [], ORDER_CHUNK_PREFIX);
      if (mergedOrders.length > 0 || orderChunkCount > 0) {
        parsed.orders = mergedOrders;
      }
      delete parsed._ordersChunkCount;
    }

    if (
      inventoryChunkCount > 0 ||
      (Array.isArray(parsed.inventory) && parsed.inventory.length === 0)
    ) {
      const invRows = await context.env.DB.prepare(
        "SELECT id, state_json FROM workspace_snapshots WHERE id LIKE 'inventory_chunk_%'"
      ).all<{ id: string; state_json: string }>();
      const mergedInventory = mergeChunkRows(invRows.results || [], INVENTORY_CHUNK_PREFIX);
      if (mergedInventory.length > 0 || inventoryChunkCount > 0) {
        parsed.inventory = mergedInventory;
      }
      delete parsed._inventoryChunkCount;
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
    const inventory = Array.isArray(state.inventory) ? state.inventory : [];
    const nowIso = new Date().toISOString();

    const upsertSql = `INSERT INTO workspace_snapshots (id, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`;

    const chunkStatements = [];
    let ordersChunkCount = 0;
    let savedOrdersCount = orders.length;
    let inventoryChunkCount = 0;
    let savedInventoryCount = inventory.length;

    const rawOrdersLength = JSON.stringify(orders).length;
    if (rawOrdersLength > INLINE_ORDER_BYTES_THRESHOLD || orders.length > 100) {
      const orderPack = chunkRecordsByJsonBytes(orders, {
        maxBytes: DEFAULT_MAX_CHUNK_BYTES,
        maxItems: 100,
        maxChunks: MAX_ORDER_CHUNKS,
      });
      ordersChunkCount = orderPack.chunks.length;
      savedOrdersCount = orderPack.savedCount;
      for (let i = 0; i < orderPack.chunks.length; i += 1) {
        chunkStatements.push(
          context.env.DB.prepare(upsertSql).bind(
            `${ORDER_CHUNK_PREFIX}${i}`,
            orderPack.chunks[i],
            nowIso
          )
        );
      }
      state.orders = [];
      state._ordersChunkCount = ordersChunkCount;
    } else {
      delete state._ordersChunkCount;
    }

    const rawInventoryLength = JSON.stringify(inventory).length;
    if (rawInventoryLength > INLINE_INVENTORY_BYTES_THRESHOLD || inventory.length > 150) {
      const inventoryPack = chunkRecordsByJsonBytes(inventory, {
        maxBytes: DEFAULT_MAX_CHUNK_BYTES,
        maxItems: 250,
        maxChunks: MAX_INVENTORY_CHUNKS,
      });
      inventoryChunkCount = inventoryPack.chunks.length;
      savedInventoryCount = inventoryPack.savedCount;
      for (let i = 0; i < inventoryPack.chunks.length; i += 1) {
        chunkStatements.push(
          context.env.DB.prepare(upsertSql).bind(
            `${INVENTORY_CHUNK_PREFIX}${i}`,
            inventoryPack.chunks[i],
            nowIso
          )
        );
      }
      state.inventory = [];
      state._inventoryChunkCount = inventoryChunkCount;
    } else {
      delete state._inventoryChunkCount;
    }

    let serialized = JSON.stringify(state);
    if (serialized.length > 900_000 && Array.isArray(state.stockLogs)) {
      state.stockLogs = state.stockLogs.slice(0, 500);
      serialized = JSON.stringify(state);
    }
    if (serialized.length > 900_000) {
      return jsonResponse(
        {
          error: `Workspace core snapshot (${Math.round(serialized.length / 1024)} KB) exceeds maximum safe D1 row size.`,
        },
        413
      );
    }

    // Write all chunk rows first in small D1 batches, then update the primary pointer row
    await runStatementsInBatches(context.env.DB, chunkStatements);
    await context.env.DB.prepare(upsertSql).bind(WORKSPACE_ROW_ID, serialized, nowIso).run();

    // Clean up stale trailing order and inventory chunks
    const [existingOrderChunks, existingInvChunks] = await Promise.all([
      context.env.DB.prepare(
        "SELECT id FROM workspace_snapshots WHERE id LIKE 'orders_chunk_%'"
      ).all<{ id: string }>(),
      context.env.DB.prepare(
        "SELECT id FROM workspace_snapshots WHERE id LIKE 'inventory_chunk_%'"
      ).all<{ id: string }>(),
    ]);

    const staleIds = [
      ...findStaleChunkIds(existingOrderChunks.results || [], ORDER_CHUNK_PREFIX, ordersChunkCount),
      ...findStaleChunkIds(existingInvChunks.results || [], INVENTORY_CHUNK_PREFIX, inventoryChunkCount),
    ];

    if (staleIds.length > 0) {
      const deleteStmts = staleIds.map((id) =>
        context.env.DB!.prepare('DELETE FROM workspace_snapshots WHERE id = ?').bind(id)
      );
      await runStatementsInBatches(context.env.DB, deleteStmts);
    }

    return jsonResponse({
      d1Bound: true,
      saved: true,
      ordersChunkCount,
      inventoryChunkCount,
      savedOrdersCount,
      savedInventoryCount,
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
