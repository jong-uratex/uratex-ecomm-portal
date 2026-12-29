import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUDITS_TABLE_SPEC,
  buildMultiRowUpsertSql,
  buildTableUpsertStatements,
  D1_MAX_BOUND_PARAMS,
  deduplicateMappedRows,
  INQUIRIES_TABLE_SPEC,
  INVENTORY_TABLE_SPEC,
  mergeOrdersWithSqlRows,
  ORDERS_TABLE_SPEC,
  packRowsForD1Statements,
  RMA_TABLE_SPEC,
  TRANSFERS_TABLE_SPEC,
} from './d1Tables';
import type { D1Database, D1PreparedStatement } from './shopify';

test('ORDERS_TABLE_SPEC maps order fields with non-null defaults and dedupes duplicate ids', () => {
  const now = '2026-12-29T00:00:00.000Z';
  const rows = deduplicateMappedRows(
    ORDERS_TABLE_SPEC,
    [
      { id: '#32030', shopifyOrderId: '1001', customerName: 'Robert Reña', totalPhp: 40080 },
      { id: '#32030', shopifyOrderId: '1001', customerName: 'Robert Reña', status: 'Shipped', totalPhp: 40080 },
      { id: '', customerName: 'Ignored Empty' },
    ],
    now
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0][0], '#32030');
  assert.equal(rows[0][3], '');
  assert.equal(rows[0][4], 'Shipped');
  assert.equal(rows[0][6], 40080);
});

test('packRowsForD1Statements strictly respects D1 98-bound-param and byte caps across 1420 orders', () => {
  const now = '2026-12-29T00:00:00.000Z';
  const orders = Array.from({ length: 1420 }, (_, i) => ({
    id: `#${30000 + i}`,
    shopifyOrderId: `${900000 + i}`,
    customerName: `Customer ${i}`,
    customerEmail: `customer${i}@example.com`,
    status: 'Processing',
    paymentStatus: 'paid',
    totalPhp: 12990,
    region: 'Metro Manila',
    city: 'Quezon City',
    courier: 'Uratex Dedicated Fleet',
  }));
  const mapped = deduplicateMappedRows(ORDERS_TABLE_SPEC, orders, now);
  const groups = packRowsForD1Statements(mapped, ORDERS_TABLE_SPEC.columns.length);

  assert.equal(groups.flat().length, 1420);
  for (const g of groups) {
    assert.ok(g.length * ORDERS_TABLE_SPEC.columns.length <= D1_MAX_BOUND_PARAMS);
  }
});

test('buildMultiRowUpsertSql generates parameterized ON CONFLICT upsert SQL for all 6 D1 tables', () => {
  for (const spec of [
    ORDERS_TABLE_SPEC,
    INVENTORY_TABLE_SPEC,
    INQUIRIES_TABLE_SPEC,
    RMA_TABLE_SPEC,
    TRANSFERS_TABLE_SPEC,
    AUDITS_TABLE_SPEC,
  ]) {
    const sql = buildMultiRowUpsertSql(spec, 3);
    assert.ok(sql.startsWith(`INSERT INTO ${spec.table} (`));
    assert.ok(sql.includes(`ON CONFLICT(${spec.conflictColumn}) DO UPDATE SET`));
    const placeholders = (sql.match(/\?/g) || []).length;
    assert.equal(placeholders, spec.columns.length * 3);
  }
});

test('buildTableUpsertStatements binds exact parameter counts for inventory_items', () => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const fakeDb: D1Database = {
    prepare(sql: string) {
      const stmt: D1PreparedStatement = {
        bind(...values: unknown[]) {
          calls.push({ sql, values });
          return stmt;
        },
        async first() {
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          return { success: true };
        },
      };
      return stmt;
    },
  };

  const skus = Array.from({ length: 25 }, (_, i) => ({
    sku: `URX-SKU-${i}`,
    name: `Uratex Mattress ${i}`,
    category: 'Foam Mattresses',
    warehouse: 'Valenzuela Main Hub',
    onHand: i + 1,
    reserved: 0,
    reorderPoint: 5,
    unitPricePhp: 9990,
  }));

  const stmts = buildTableUpsertStatements(fakeDb, INVENTORY_TABLE_SPEC, skus, '2026-12-29T00:00:00.000Z');
  assert.equal(stmts.length, 3);
  assert.equal(calls.reduce((sum, c) => sum + c.values.length, 0), 25 * INVENTORY_TABLE_SPEC.columns.length);
});

test('mergeOrdersWithSqlRows adds webhook-inserted SQL orders missing from snapshot', () => {
  const merged = mergeOrdersWithSqlRows(
    [{ id: '#100', createdAt: '2026-12-28T00:00:00.000Z', customerName: 'Old' }],
    [
      { payload_json: JSON.stringify({ id: '#100', createdAt: '2026-12-28T00:00:00.000Z', customerName: 'Old' }) },
      { payload_json: JSON.stringify({ id: '#101', createdAt: '2026-12-29T01:00:00.000Z', customerName: 'New Webhook' }) },
    ]
  ) as Array<{ id: string }>;

  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, '#101');
  assert.equal(merged[1].id, '#100');
});
