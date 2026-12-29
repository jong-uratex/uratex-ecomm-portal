import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkRecordsByJsonBytes,
  DEFAULT_MAX_CHUNK_BYTES,
  findStaleChunkIds,
  INVENTORY_CHUNK_PREFIX,
  MAX_INVENTORY_CHUNKS,
  MAX_ORDER_CHUNKS,
  mergeChunkRows,
  ORDER_CHUNK_PREFIX,
} from './workspaceChunks';

test('chunkRecordsByJsonBytes chunks 1500 orders and round-trips identically', () => {
  const orders = Array.from({ length: 1500 }, (_, i) => ({
    id: `#${33328 - i}`,
    shopifyOrderId: String(6000000000 + i),
    customerName: `Customer ${i}`,
    customerEmail: `customer${i}@example.com`,
    shippingAddress: '123 Ortigas Avenue Extension, Pasig City, Metro Manila 1605 Philippines',
    totalPhp: 6989 + (i % 50) * 100,
    items: [
      {
        sku: `URX-SKU-${i % 100}`,
        name: 'Uratex Classic Mattress-in-Box Queen Size',
        variant: 'Queen 6x60x75',
        quantity: 1,
        unitPricePhp: 6989,
      },
    ],
    notes: [],
    trackingHistory: [],
  }));

  const pack = chunkRecordsByJsonBytes(orders, {
    maxBytes: DEFAULT_MAX_CHUNK_BYTES,
    maxItems: 100,
    maxChunks: MAX_ORDER_CHUNKS,
  });

  assert.equal(pack.truncated, false);
  assert.equal(pack.savedCount, 1500);
  assert.ok(pack.chunks.length >= 15);
  for (const chunk of pack.chunks) {
    assert.ok(chunk.length <= DEFAULT_MAX_CHUNK_BYTES, `Chunk exceeded max bytes: ${chunk.length}`);
  }

  // Simulate rows returned in arbitrary SQL order
  const rows = pack.chunks
    .map((json, idx) => ({ id: `${ORDER_CHUNK_PREFIX}${idx}`, state_json: json }))
    .reverse();
  const merged = mergeChunkRows(rows, ORDER_CHUNK_PREFIX) as Array<{ id: string }>;
  assert.equal(merged.length, 1500);
  assert.equal(merged[0].id, '#33328');
  assert.equal(merged[1499].id, '#31829');
});

test('chunkRecordsByJsonBytes chunks 3000 inventory SKUs with long CDN image URLs safely under 350 KB', () => {
  const inventory = Array.from({ length: 3000 }, (_, i) => ({
    sku: `URX-MAT-${String(i).padStart(5, '0')}`,
    name: `Uratex Orthocare Balance Premium Foam Mattress Model ${i}`,
    category: 'Orthocare',
    sizeVariant: 'Queen 8x60x75 Inches',
    warehouse: 'Valenzuela Main Hub',
    onHand: 10 + (i % 40),
    reserved: 2,
    reorderPoint: 8,
    unitPricePhp: 18500,
    imageUrl: `https://cdn.shopify.com/s/files/1/0123/4567/8901/products/uratex-orthocare-balance-mattress-variant-photo-${i}.jpg?v=1735456789&width=1200`,
    lastRestocked: '2026-12-29T00:00:00.000Z',
  }));

  const rawBytes = JSON.stringify(inventory).length;
  assert.ok(rawBytes > 1_000_000, `Expected >1MB raw inventory payload, got ${rawBytes}`);

  const pack = chunkRecordsByJsonBytes(inventory, {
    maxBytes: DEFAULT_MAX_CHUNK_BYTES,
    maxItems: 250,
    maxChunks: MAX_INVENTORY_CHUNKS,
  });

  assert.equal(pack.truncated, false);
  assert.equal(pack.savedCount, 3000);
  assert.ok(pack.chunks.length >= 4);
  for (const chunk of pack.chunks) {
    assert.ok(chunk.length <= DEFAULT_MAX_CHUNK_BYTES);
  }

  const rows = pack.chunks.map((json, idx) => ({
    id: `${INVENTORY_CHUNK_PREFIX}${idx}`,
    state_json: json,
  }));
  const merged = mergeChunkRows(rows, INVENTORY_CHUNK_PREFIX) as Array<{ sku: string }>;
  assert.equal(merged.length, 3000);
  assert.equal(merged[0].sku, 'URX-MAT-00000');
  assert.equal(merged[2999].sku, 'URX-MAT-02999');
});

test('findStaleChunkIds removes only stale chunks matching the given prefix', () => {
  const rows = [
    { id: 'primary' },
    { id: 'rbac_config' },
    { id: 'orders_chunk_0' },
    { id: 'orders_chunk_1' },
    { id: 'orders_chunk_2' },
    { id: 'orders_chunk_bad' },
    { id: 'inventory_chunk_0' },
    { id: 'inventory_chunk_5' },
  ];

  assert.deepEqual(findStaleChunkIds(rows, ORDER_CHUNK_PREFIX, 2), [
    'orders_chunk_2',
    'orders_chunk_bad',
  ]);
  assert.deepEqual(findStaleChunkIds(rows, INVENTORY_CHUNK_PREFIX, 1), ['inventory_chunk_5']);
  assert.deepEqual(findStaleChunkIds(rows, ORDER_CHUNK_PREFIX, 0), [
    'orders_chunk_0',
    'orders_chunk_1',
    'orders_chunk_2',
    'orders_chunk_bad',
  ]);
});
