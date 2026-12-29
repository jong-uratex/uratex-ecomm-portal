import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShopifyUrl,
  getShopifyConfig,
  normalizeShopifyOrder,
  SAFE_ORDER_ID_REGEX,
  sanitizeCancelBody,
  sanitizeOrderPatchBody,
} from './shopify';

test('getShopifyConfig enforces .myshopify.com host allowlist and safe API version', () => {
  const bad = getShopifyConfig({
    SHOPIFY_STORE_DOMAIN: 'evil.example.com',
    SHOPIFY_API_VERSION: 'invalid',
    SHOPIFY_ADMIN_ACCESS_TOKEN: 'shpat_secret',
  });
  assert.equal(bad.storeDomain, 'uratex-philippines.myshopify.com');
  assert.equal(bad.apiVersion, '2025-01');
  assert.equal(bad.hasToken, true);

  const valid = getShopifyConfig({
    SHOPIFY_STORE_DOMAIN: 'uratex-philippines.myshopify.com',
    SHOPIFY_API_VERSION: '2025-04',
  });
  assert.equal(valid.storeDomain, 'uratex-philippines.myshopify.com');
  assert.equal(valid.apiVersion, '2025-04');
  assert.equal(valid.hasToken, false);
});

test('buildShopifyUrl builds HTTPS Admin API URL strictly against myshopify.com', () => {
  const cfg = getShopifyConfig({});
  const url = buildShopifyUrl(cfg, '/orders.json?status=any');
  assert.equal(url.protocol, 'https:');
  assert.equal(url.hostname, 'uratex-philippines.myshopify.com');
  assert.equal(url.pathname, '/admin/api/2025-01/orders.json');
  assert.throws(() =>
    buildShopifyUrl({ ...cfg, storeDomain: '127.0.0.1' }, '/shop.json')
  );
});

test('SAFE_ORDER_ID_REGEX and body sanitizers validate untrusted inputs', () => {
  assert.equal(SAFE_ORDER_ID_REGEX.test('589234101'), true);
  assert.equal(SAFE_ORDER_ID_REGEX.test('../shop'), false);

  const patch = sanitizeOrderPatchBody(
    { note: 'Deliver morning', tags: ['VIP', '  NCR '], shippingAddress: '123 Ayala Ave' },
    '589234101'
  );
  assert.equal(patch.tags, 'VIP, NCR');
  assert.deepEqual(patch.shipping_address, { address1: '123 Ayala Ave' });

  assert.deepEqual(sanitizeCancelBody({ reason: 'unknown', restock: 1 }), {
    reason: 'customer',
    restock: true,
  });
});

test('normalizeShopifyOrder maps Shopify payload to Uratex portal order structure', () => {
  const normalized = normalizeShopifyOrder({
    id: 9001,
    name: '#URX-9001',
    email: 'test@uratex.com.ph',
    total_price: '28990.00',
    financial_status: 'paid',
    fulfillment_status: 'fulfilled',
    shipping_address: { city: 'Cebu City', province: 'Cebu', address1: 'Banilad' },
    customer: { first_name: 'Ana', last_name: 'Reyes' },
    fulfillments: [{ tracking_company: 'Transportify', tracking_number: 'TRN-1', shipment_status: 'delivered' }],
    line_items: [{ sku: 'URX-OCB-Q60', title: 'Orthocare Balance', quantity: 1, price: '28990' }],
  });
  assert.equal(normalized.id, '#URX-9001');
  assert.equal(normalized.region, 'Visayas');
  assert.equal(normalized.status, 'Delivered');
  assert.equal(normalized.customerName, 'Ana Reyes');
  assert.equal(normalized.trackingNumber, 'TRN-1');
});
