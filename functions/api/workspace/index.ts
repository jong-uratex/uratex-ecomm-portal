import { requireAuth } from '../../_shared/auth';
import {
  AUDITS_TABLE_SPEC,
  buildTableUpsertStatements,
  INQUIRIES_TABLE_SPEC,
  INVENTORY_TABLE_SPEC,
  mergeOrdersWithSqlRows,
  ORDERS_TABLE_SPEC,
  pickRecordsById,
  readD1TableCounts,
  RMA_TABLE_SPEC,
  runStatementsInBatches,
  TRANSFERS_TABLE_SPEC,
} from '../../_shared/d1Tables';
import { CfPagesContext, D1PreparedStatement, jsonResponse } from '../../_shared/shopify';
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

interface DirtyPayload {
  full?: boolean;
  orderIds?: string[];
  skus?: string[];
  ticketIds?: string[];
  rmaIds?: string[];
  transferIds?: string[];
  auditIds?: string[];
}

function toIdSet(values: unknown): Set<string> | null {
  if (!Array.isArray(values)) return null;
  const set = new Set<string>();
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) set.add(v.trim());
  }
  return set;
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

    // Check real D1 relational table counts and surface any webhook-inserted orders not yet in snapshot
    const tableCounts = await readD1TableCounts(context.env.DB);
    const snapshotOrders = Array.isArray(parsed.orders) ? parsed.orders : [];
    const snapshotInventory = Array.isArray(parsed.inventory) ? parsed.inventory : [];
    const snapshotTickets = Array.isArray(parsed.inquiries) ? parsed.inquiries : [];
    const snapshotRmas = Array.isArray(parsed.rmaClaims) ? parsed.rmaClaims : [];
    const snapshotTransfers = Array.isArray(parsed.stockTransfers) ? parsed.stockTransfers : [];
    const snapshotAudits = Array.isArray(parsed.auditSessions) ? parsed.auditSessions : [];

    if (tableCounts.ordersCount > snapshotOrders.length) {
      const allSqlOrders: Array<{ payload_json: string; updated_at: string }> = [];
      const PAGE = 1000;
      const MAX_PAGES = 60;
      for (let i = 0; i < MAX_PAGES; i += 1) {
        const batch = await context.env.DB.prepare(
          'SELECT payload_json, updated_at FROM orders ORDER BY created_at DESC LIMIT ? OFFSET ?'
        )
          .bind(PAGE, i * PAGE)
          .all<{ payload_json: string; updated_at: string }>();
        const rows = batch.results || [];
        allSqlOrders.push(...rows);
        if (rows.length < PAGE) break;
      }
      parsed.orders = mergeOrdersWithSqlRows(snapshotOrders, allSqlOrders);
    }

    const needsTableBackfill =
      tableCounts.ordersCount !== snapshotOrders.length ||
      tableCounts.inventoryCount !== snapshotInventory.length ||
      tableCounts.ticketsCount !== snapshotTickets.length ||
      tableCounts.rmaCount !== snapshotRmas.length ||
      tableCounts.transfersCount !== snapshotTransfers.length ||
      tableCounts.auditsCount !== snapshotAudits.length;

    const webhookRows = await context.env.DB.prepare(
      'SELECT id, topic, shopify_domain, order_ref, received_at FROM webhook_events ORDER BY received_at DESC LIMIT 20'
    ).all();

    return jsonResponse({
      d1Bound: true,
      updatedAt: row.updated_at,
      state: parsed,
      webhookEvents: webhookRows.results || [],
      tableCounts,
      needsTableBackfill,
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
    const body = (await context.request.json()) as {
      state?: unknown;
      dirty?: DirtyPayload;
    };
    if (!body || typeof body.state !== 'object' || body.state === null) {
      return jsonResponse({ error: 'Invalid workspace payload.' }, 400);
    }

    const db = context.env.DB;
    const state = { ...(body.state as Record<string, unknown>) };
    const orders = Array.isArray(state.orders) ? state.orders : [];
    const inventory = Array.isArray(state.inventory) ? state.inventory : [];
    const inquiries = Array.isArray(state.inquiries) ? state.inquiries : [];
    const rmaClaims = Array.isArray(state.rmaClaims) ? state.rmaClaims : [];
    const stockTransfers = Array.isArray(state.stockTransfers) ? state.stockTransfers : [];
    const auditSessions = Array.isArray(state.auditSessions) ? state.auditSessions : [];
    const nowIso = new Date().toISOString();

    const upsertSql = `INSERT INTO workspace_snapshots (id, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`;

    const chunkStatements: D1PreparedStatement[] = [];
    let ordersChunkCount = 0;
    let savedOrdersCount = orders.length;
    let inventoryChunkCount = 0;
    let savedInventoryCount = inventory.length;

    const rawOrdersLength = JSON.stringify(orders).length;
    if (rawOrdersLength > INLINE_ORDER_BYTES_THRESHOLD || orders.length > 100) {
      const orderPack = chunkRecordsByJsonBytes(orders, {
        maxBytes: DEFAULT_MAX_CHUNK_BYTES,
        maxItems: 250,
        maxChunks: MAX_ORDER_CHUNKS,
      });
      ordersChunkCount = orderPack.chunks.length;
      savedOrdersCount = orderPack.savedCount;
      for (let i = 0; i < orderPack.chunks.length; i += 1) {
        chunkStatements.push(
          db.prepare(upsertSql).bind(`${ORDER_CHUNK_PREFIX}${i}`, orderPack.chunks[i], nowIso)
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
          db.prepare(upsertSql).bind(`${INVENTORY_CHUNK_PREFIX}${i}`, inventoryPack.chunks[i], nowIso)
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

    // 1. Save chunk rows + primary pointer snapshot row
    await runStatementsInBatches(db, chunkStatements, 8);
    await db.prepare(upsertSql).bind(WORKSPACE_ROW_ID, serialized, nowIso).run();

    // 2. Clean up stale trailing order and inventory snapshot chunks
    const [existingOrderChunks, existingInvChunks] = await Promise.all([
      db.prepare("SELECT id FROM workspace_snapshots WHERE id LIKE 'orders_chunk_%'").all<{ id: string }>(),
      db.prepare("SELECT id FROM workspace_snapshots WHERE id LIKE 'inventory_chunk_%'").all<{ id: string }>(),
    ]);

    const staleIds = [
      ...findStaleChunkIds(existingOrderChunks.results || [], ORDER_CHUNK_PREFIX, ordersChunkCount),
      ...findStaleChunkIds(existingInvChunks.results || [], INVENTORY_CHUNK_PREFIX, inventoryChunkCount),
    ];

    if (staleIds.length > 0) {
      const deleteStmts = staleIds.map((id) =>
        db.prepare('DELETE FROM workspace_snapshots WHERE id = ?').bind(id)
      );
      await runStatementsInBatches(db, deleteStmts, 20);
    }

    // 3. Mirror every record into the real Cloudflare D1 SQL tables
    const dirty = body.dirty || {};
    const existingCounts = await readD1TableCounts(db);
    const fullAll = Boolean(dirty.full);

    const ordersToWrite =
      fullAll || existingCounts.ordersCount !== orders.length
        ? orders
        : pickRecordsById(orders, 'id', toIdSet(dirty.orderIds));
    const inventoryToWrite =
      fullAll || existingCounts.inventoryCount !== inventory.length
        ? inventory
        : pickRecordsById(inventory, 'sku', toIdSet(dirty.skus));
    const ticketsToWrite =
      fullAll || existingCounts.ticketsCount !== inquiries.length
        ? inquiries
        : pickRecordsById(inquiries, 'id', toIdSet(dirty.ticketIds) ?? null);
    const rmasToWrite =
      fullAll || existingCounts.rmaCount !== rmaClaims.length
        ? rmaClaims
        : pickRecordsById(rmaClaims, 'id', toIdSet(dirty.rmaIds) ?? null);
    const transfersToWrite =
      fullAll || existingCounts.transfersCount !== stockTransfers.length
        ? stockTransfers
        : pickRecordsById(stockTransfers, 'id', toIdSet(dirty.transferIds) ?? null);
    const auditsToWrite =
      fullAll || existingCounts.auditsCount !== auditSessions.length
        ? auditSessions
        : pickRecordsById(auditSessions, 'id', toIdSet(dirty.auditIds) ?? null);

    const tableStatements: D1PreparedStatement[] = [
      ...buildTableUpsertStatements(db, ORDERS_TABLE_SPEC, ordersToWrite, nowIso),
      ...buildTableUpsertStatements(db, INVENTORY_TABLE_SPEC, inventoryToWrite, nowIso),
      ...buildTableUpsertStatements(db, INQUIRIES_TABLE_SPEC, ticketsToWrite, nowIso),
      ...buildTableUpsertStatements(db, RMA_TABLE_SPEC, rmasToWrite, nowIso),
      ...buildTableUpsertStatements(db, TRANSFERS_TABLE_SPEC, transfersToWrite, nowIso),
      ...buildTableUpsertStatements(db, AUDITS_TABLE_SPEC, auditsToWrite, nowIso),
    ];

    if (tableStatements.length > 0) {
      await runStatementsInBatches(db, tableStatements);
    }

    const updatedCounts = await readD1TableCounts(db);

    return jsonResponse({
      d1Bound: true,
      saved: true,
      ordersChunkCount,
      inventoryChunkCount,
      savedOrdersCount,
      savedInventoryCount,
      syncedTableRows: {
        orders: ordersToWrite.length,
        inventory: inventoryToWrite.length,
        inquiries: ticketsToWrite.length,
        rmaClaims: rmasToWrite.length,
        stockTransfers: transfersToWrite.length,
        auditSessions: auditsToWrite.length,
      },
      tableCounts: updatedCounts,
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
