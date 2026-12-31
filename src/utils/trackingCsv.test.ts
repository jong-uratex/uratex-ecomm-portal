import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_ORDERS } from '../data/seedData';
import { parseBulkTrackingCsv } from './trackingCsv';

test('parseBulkTrackingCsv parses headers, quoted cells, and strips non-HTTPS URLs', () => {
  const targetOrder = INITIAL_ORDERS.find(
    (o) => o.status !== 'Cancelled' && o.status !== 'Returned'
  )!;
  const cancelledOrder = INITIAL_ORDERS.find((o) => o.status === 'Cancelled');

  const lines = [
    'order_id,courier,tracking_number,tracking_url',
    `"${targetOrder.id}","LBC Express","LBC-7788","https://tracking.lbcexpress.com/LBC-7788"`,
    `"${targetOrder.id.replace('#', '')}","Transportify","TRN-9900","javascript:alert(1)"`,
    '"#DOES-NOT-EXIST","J&T Express","JT-111","https://jtexpress.ph/111"',
    ...(cancelledOrder
      ? [`"${cancelledOrder.id}","LBC Express","LBC-000","https://tracking.lbcexpress.com/000"`]
      : []),
  ];

  const result = parseBulkTrackingCsv(lines.join('\n'), INITIAL_ORDERS);
  assert.equal(result.matchedCount, 2);
  assert.equal(result.unmatchedCount, 1);
  assert.equal(result.invalidCount, cancelledOrder ? 1 : 0);

  assert.equal(result.rows[0].status, 'matched');
  assert.equal(result.rows[0].trackingUrl, 'https://tracking.lbcexpress.com/LBC-7788');
  assert.equal(result.rows[1].status, 'matched');
  assert.equal(result.rows[1].trackingUrl, '');
  assert.ok(result.rows[1].reason?.includes('HTTPS'));
  assert.equal(result.rows[2].status, 'unmatched');
});

test('parseBulkTrackingCsv handles empty input and missing tracking numbers', () => {
  assert.deepEqual(parseBulkTrackingCsv('   \n  ', INITIAL_ORDERS), {
    rows: [],
    matchedCount: 0,
    unmatchedCount: 0,
    invalidCount: 0,
  });

  const missing = parseBulkTrackingCsv('#URX-10482,LBC Express,,', INITIAL_ORDERS);
  assert.equal(missing.invalidCount, 1);
  assert.equal(missing.rows[0].status, 'invalid');
});
