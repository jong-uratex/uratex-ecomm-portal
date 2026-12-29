import { D1Database, D1PreparedStatement } from './shopify';

export const D1_MAX_BOUND_PARAMS = 98;
export const D1_MAX_STATEMENT_BYTES = 70_000;
export const D1_BATCH_SIZE = 40;

export interface TableUpsertSpec {
  table: string;
  conflictColumn: string;
  columns: string[];
  updateColumns: string[];
  mapRow: (record: Record<string, unknown>, nowIso: string) => unknown[] | null;
}

function asStr(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function asOptStr(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number') return String(value);
  return null;
}

function asNum(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function asInt(value: unknown, fallback = 0): number {
  return Math.round(asNum(value, fallback));
}

function safeJson(value: unknown, maxLen = 60_000): string {
  try {
    const raw = JSON.stringify(value ?? {});
    if (raw.length <= maxLen) return raw;
    return JSON.stringify({ _truncated: true, originalBytes: raw.length });
  } catch {
    return '{}';
  }
}

export const ORDERS_TABLE_SPEC: TableUpsertSpec = {
  table: 'orders',
  conflictColumn: 'id',
  columns: [
    'id',
    'shopify_order_id',
    'customer_name',
    'customer_email',
    'status',
    'payment_status',
    'total_php',
    'region',
    'city',
    'courier',
    'tracking_number',
    'payload_json',
    'created_at',
    'updated_at',
  ],
  updateColumns: [
    'shopify_order_id',
    'customer_name',
    'customer_email',
    'status',
    'payment_status',
    'total_php',
    'region',
    'city',
    'courier',
    'tracking_number',
    'payload_json',
    'updated_at',
  ],
  mapRow(record, nowIso) {
    const id = asStr(record.id).trim();
    if (!id) return null;
    const createdAt = asStr(record.createdAt, nowIso) || nowIso;
    const updatedAt = asStr(record.updatedAt, nowIso) || nowIso;
    return [
      id,
      asStr(record.shopifyOrderId, id),
      asStr(record.customerName, 'Unknown Customer'),
      asStr(record.customerEmail, ''),
      asStr(record.status, 'Processing'),
      asStr(record.paymentStatus, 'pending'),
      asNum(record.totalPhp, 0),
      asStr(record.region, 'Metro Manila'),
      asStr(record.city, ''),
      asStr(record.courier, 'Uratex Dedicated Fleet'),
      asOptStr(record.trackingNumber),
      safeJson(record),
      createdAt,
      updatedAt,
    ];
  },
};

export const INVENTORY_TABLE_SPEC: TableUpsertSpec = {
  table: 'inventory_items',
  conflictColumn: 'sku',
  columns: [
    'sku',
    'name',
    'category',
    'warehouse',
    'on_hand',
    'reserved',
    'reorder_point',
    'unit_price_php',
    'updated_at',
  ],
  updateColumns: [
    'name',
    'category',
    'warehouse',
    'on_hand',
    'reserved',
    'reorder_point',
    'unit_price_php',
    'updated_at',
  ],
  mapRow(record, nowIso) {
    const sku = asStr(record.sku).trim();
    if (!sku) return null;
    return [
      sku,
      asStr(record.name, sku),
      asStr(record.category, 'Foam Mattresses'),
      asStr(record.warehouse, 'Valenzuela Main Hub'),
      asInt(record.onHand, 0),
      asInt(record.reserved, 0),
      asInt(record.reorderPoint, 5),
      asNum(record.unitPricePhp, 0),
      asStr(record.lastRestocked, nowIso) || nowIso,
    ];
  },
};

export const INQUIRIES_TABLE_SPEC: TableUpsertSpec = {
  table: 'inquiry_tickets',
  conflictColumn: 'id',
  columns: [
    'id',
    'order_id',
    'customer_name',
    'category',
    'channel',
    'status',
    'priority',
    'assignee',
    'sla_target_hours',
    'payload_json',
    'created_at',
    'updated_at',
    'resolved_at',
  ],
  updateColumns: [
    'order_id',
    'customer_name',
    'category',
    'channel',
    'status',
    'priority',
    'assignee',
    'sla_target_hours',
    'payload_json',
    'updated_at',
    'resolved_at',
  ],
  mapRow(record, nowIso) {
    const id = asStr(record.id).trim();
    if (!id) return null;
    const createdAt = asStr(record.createdAt, nowIso) || nowIso;
    const updatedAt = asStr(record.updatedAt, createdAt) || nowIso;
    return [
      id,
      asOptStr(record.orderId),
      asStr(record.customerName, 'Unknown Customer'),
      asStr(record.category, 'Order Tracking'),
      asStr(record.channel, 'Email'),
      asStr(record.status, 'Open'),
      asStr(record.priority, 'Normal'),
      asStr(record.assignee, 'Unassigned'),
      asInt(record.slaTargetHours, 24),
      safeJson(record),
      createdAt,
      updatedAt,
      asOptStr(record.resolvedAt),
    ];
  },
};

export const RMA_TABLE_SPEC: TableUpsertSpec = {
  table: 'rma_claims',
  conflictColumn: 'id',
  columns: [
    'id',
    'order_id',
    'sku',
    'claim_type',
    'status',
    'customer_name',
    'payload_json',
    'created_at',
    'updated_at',
  ],
  updateColumns: [
    'order_id',
    'sku',
    'claim_type',
    'status',
    'customer_name',
    'payload_json',
    'updated_at',
  ],
  mapRow(record, nowIso) {
    const id = asStr(record.id).trim();
    if (!id) return null;
    const createdAt = asStr(record.createdAt, nowIso) || nowIso;
    const updatedAt = asStr(record.updatedAt, createdAt) || nowIso;
    return [
      id,
      asStr(record.orderId, ''),
      asStr(record.sku, ''),
      asStr(record.type, 'Return'),
      asStr(record.status, 'Requested'),
      asStr(record.customerName, 'Unknown Customer'),
      safeJson(record),
      createdAt,
      updatedAt,
    ];
  },
};

export const TRANSFERS_TABLE_SPEC: TableUpsertSpec = {
  table: 'stock_transfers',
  conflictColumn: 'id',
  columns: [
    'id',
    'sku',
    'from_warehouse',
    'to_warehouse',
    'quantity',
    'status',
    'requested_by',
    'created_at',
    'updated_at',
  ],
  updateColumns: [
    'sku',
    'from_warehouse',
    'to_warehouse',
    'quantity',
    'status',
    'requested_by',
    'updated_at',
  ],
  mapRow(record, nowIso) {
    const id = asStr(record.id).trim();
    if (!id) return null;
    const createdAt = asStr(record.createdAt, nowIso) || nowIso;
    const updatedAt = asStr(record.updatedAt, createdAt) || nowIso;
    return [
      id,
      asStr(record.sku, ''),
      asStr(record.fromHub, 'Valenzuela Main Hub'),
      asStr(record.toHub, 'Calamba South Hub'),
      asInt(record.quantity, 0),
      asStr(record.status, 'Requested'),
      asStr(record.requestedBy, 'System'),
      createdAt,
      updatedAt,
    ];
  },
};

export const AUDITS_TABLE_SPEC: TableUpsertSpec = {
  table: 'inventory_audit_sessions',
  conflictColumn: 'id',
  columns: [
    'id',
    'warehouse',
    'auditor',
    'total_variance_units',
    'total_variance_php',
    'payload_json',
    'created_at',
  ],
  updateColumns: [
    'warehouse',
    'auditor',
    'total_variance_units',
    'total_variance_php',
    'payload_json',
  ],
  mapRow(record, nowIso) {
    const id = asStr(record.id).trim();
    if (!id) return null;
    return [
      id,
      asStr(record.warehouse, 'Valenzuela Main Hub'),
      asStr(record.auditor, 'System'),
      asInt(record.totalVarianceUnits, 0),
      asNum(record.totalVarianceValuePhp, 0),
      safeJson(record),
      asStr(record.createdAt, nowIso) || nowIso,
    ];
  },
};

export function estimateRowBytes(values: unknown[]): number {
  let bytes = 16;
  for (const v of values) {
    if (typeof v === 'string') bytes += v.length + 4;
    else if (v !== null && v !== undefined) bytes += 12;
    else bytes += 4;
  }
  return bytes;
}

export function deduplicateMappedRows(
  spec: TableUpsertSpec,
  records: unknown[],
  nowIso: string
): unknown[][] {
  const byPk = new Map<string, unknown[]>();
  const pkIndex = spec.columns.indexOf(spec.conflictColumn);
  for (const item of records) {
    if (!item || typeof item !== 'object') continue;
    const mapped = spec.mapRow(item as Record<string, unknown>, nowIso);
    if (!mapped) continue;
    const pk = asStr(mapped[pkIndex]).trim();
    if (!pk) continue;
    byPk.set(pk, mapped);
  }
  return Array.from(byPk.values());
}

export function packRowsForD1Statements(
  rows: unknown[][],
  columnCount: number,
  maxBoundParams = D1_MAX_BOUND_PARAMS,
  maxStatementBytes = D1_MAX_STATEMENT_BYTES
): unknown[][][] {
  if (rows.length === 0 || columnCount <= 0) return [];
  const maxRowsByParams = Math.max(1, Math.floor(maxBoundParams / columnCount));
  const groups: unknown[][][] = [];
  let current: unknown[][] = [];
  let currentBytes = 0;

  for (const row of rows) {
    const rowBytes = estimateRowBytes(row);
    const wouldExceedParams = current.length >= maxRowsByParams;
    const wouldExceedBytes = current.length > 0 && currentBytes + rowBytes > maxStatementBytes;
    if (wouldExceedParams || wouldExceedBytes) {
      groups.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(row);
    currentBytes += rowBytes;
  }
  if (current.length > 0) {
    groups.push(current);
  }
  return groups;
}

export function buildMultiRowUpsertSql(spec: TableUpsertSpec, rowCount: number): string {
  const colPlaceholder = `(${spec.columns.map(() => '?').join(', ')})`;
  const valuesClause = Array.from({ length: rowCount }, () => colPlaceholder).join(', ');
  const updates = spec.updateColumns.map((col) => `${col} = excluded.${col}`).join(', ');
  return `INSERT INTO ${spec.table} (${spec.columns.join(', ')}) VALUES ${valuesClause} ON CONFLICT(${spec.conflictColumn}) DO UPDATE SET ${updates}`;
}

export function buildTableUpsertStatements(
  db: D1Database,
  spec: TableUpsertSpec,
  records: unknown[],
  nowIso: string
): D1PreparedStatement[] {
  const mappedRows = deduplicateMappedRows(spec, records, nowIso);
  const groups = packRowsForD1Statements(mappedRows, spec.columns.length);
  return groups.map((group) => {
    const sql = buildMultiRowUpsertSql(spec, group.length);
    const flatValues = group.flat();
    return db.prepare(sql).bind(...flatValues);
  });
}

export async function runStatementsInBatches(
  db: D1Database,
  statements: D1PreparedStatement[],
  batchSize = D1_BATCH_SIZE
): Promise<void> {
  if (statements.length === 0) return;
  if (typeof db.batch === 'function') {
    for (let i = 0; i < statements.length; i += batchSize) {
      await db.batch(statements.slice(i, i + batchSize));
    }
    return;
  }
  for (const stmt of statements) {
    await stmt.run();
  }
}

export interface TableRowCounts {
  ordersCount: number;
  inventoryCount: number;
  ticketsCount: number;
  rmaCount: number;
  transfersCount: number;
  auditsCount: number;
}

export async function readD1TableCounts(db: D1Database): Promise<TableRowCounts> {
  const row = await db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM orders) AS orders_count,
        (SELECT COUNT(*) FROM inventory_items) AS inventory_count,
        (SELECT COUNT(*) FROM inquiry_tickets) AS tickets_count,
        (SELECT COUNT(*) FROM rma_claims) AS rma_count,
        (SELECT COUNT(*) FROM stock_transfers) AS transfers_count,
        (SELECT COUNT(*) FROM inventory_audit_sessions) AS audits_count`
    )
    .first<{
      orders_count?: number;
      inventory_count?: number;
      tickets_count?: number;
      rma_count?: number;
      transfers_count?: number;
      audits_count?: number;
    }>();

  return {
    ordersCount: Number(row?.orders_count || 0),
    inventoryCount: Number(row?.inventory_count || 0),
    ticketsCount: Number(row?.tickets_count || 0),
    rmaCount: Number(row?.rma_count || 0),
    transfersCount: Number(row?.transfers_count || 0),
    auditsCount: Number(row?.audits_count || 0),
  };
}

export function pickRecordsById(
  records: unknown[],
  key: string,
  ids: Set<string> | null
): unknown[] {
  if (!ids) return records;
  if (ids.size === 0) return [];
  return records.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const id = asStr((item as Record<string, unknown>)[key]).trim();
    return ids.has(id);
  });
}

export function mergeOrdersWithSqlRows(
  snapshotOrders: unknown[],
  sqlOrderRows: Array<{ payload_json?: string; updated_at?: string }>
): unknown[] {
  if (sqlOrderRows.length === 0) return snapshotOrders;
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of snapshotOrders) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = asStr(rec.id).trim();
    if (id) byId.set(id, rec);
  }
  for (const row of sqlOrderRows) {
    if (!row.payload_json) continue;
    try {
      const parsed = JSON.parse(row.payload_json) as Record<string, unknown>;
      const id = asStr(parsed.id).trim();
      if (!id || parsed._truncated) continue;
      if (!byId.has(id)) {
        byId.set(id, parsed);
      }
    } catch {
      // Ignore unreadable payload_json rows
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    asStr(b.createdAt).localeCompare(asStr(a.createdAt))
  );
}
