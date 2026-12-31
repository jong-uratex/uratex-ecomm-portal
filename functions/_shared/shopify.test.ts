import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicCredentialsStatus,
  buildShopifyUrl,
  decryptSecretValue,
  encryptSecretValue,
  extractNextPageInfo,
  getShopifyConfig,
  normalizeShopifyOrder,
  normalizeShopifyProductVariants,
  normalizeStoreDomain,
  SAFE_ORDER_ID_REGEX,
  SAFE_SKU_REGEX,
  sanitizeCancelBody,
  sanitizeFulfillmentBody,
  sanitizeOrderPatchBody,
  sanitizeRefundBody,
  validateSafeHttpsUrl,
  verifyShopifyHmac,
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

test('SAFE_ORDER_ID_REGEX, SAFE_SKU_REGEX, and body sanitizers validate untrusted inputs', () => {
  assert.equal(SAFE_ORDER_ID_REGEX.test('589234101'), true);
  assert.equal(SAFE_ORDER_ID_REGEX.test('../shop'), false);
  assert.equal(SAFE_SKU_REGEX.test('URX-OCB-Q60'), true);
  assert.equal(SAFE_SKU_REGEX.test('sku;drop table'), false);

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

  assert.deepEqual(
    sanitizeRefundBody({ amountPhp: 1234.567, reason: ' Damaged corner ', restock: true, notifyCustomer: false }),
    { amountPhp: 1234.57, reason: 'Damaged corner', restock: true, notifyCustomer: false }
  );
  assert.equal(sanitizeRefundBody({ amountPhp: -50 }).amountPhp, 0);

  assert.deepEqual(
    sanitizeFulfillmentBody({
      courier: 'LBC Express',
      trackingNumber: 'LBC-9988',
      trackingUrl: 'javascript:alert(1)',
      notifyCustomer: true,
    }),
    {
      courier: 'LBC Express',
      trackingNumber: 'LBC-9988',
      trackingUrl: '',
      notifyCustomer: true,
    }
  );
});

test('validateSafeHttpsUrl allows only HTTPS URLs', () => {
  assert.equal(validateSafeHttpsUrl('https://tracking.lbcexpress.com/123'), 'https://tracking.lbcexpress.com/123');
  assert.equal(validateSafeHttpsUrl('http://insecure.example.com'), '');
  assert.equal(validateSafeHttpsUrl('javascript:alert(1)'), '');
  assert.equal(validateSafeHttpsUrl('not a url'), '');
});

test('verifyShopifyHmac accepts valid Web Crypto HMAC-SHA256 signature and rejects tampered body', async () => {
  const secret = 'test-webhook-secret';
  const body = JSON.stringify({ id: 589234101, name: '#URX-10482' });
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body)));
  const validHmac = btoa(String.fromCharCode(...sig));

  assert.equal(await verifyShopifyHmac(body, validHmac, secret), true);
  assert.equal(await verifyShopifyHmac(`${body} `, validHmac, secret), false);
  assert.equal(await verifyShopifyHmac(body, validHmac, 'wrong-secret'), false);
  assert.equal(await verifyShopifyHmac(body, '', secret), false);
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
    fulfillments: [
      {
        tracking_company: 'Transportify',
        tracking_number: 'TRN-1',
        tracking_url: 'https://track.transportify.com.ph/TRN-1',
        shipment_status: 'delivered',
      },
    ],
    line_items: [{ sku: 'URX-OCB-Q60', title: 'Orthocare Balance', quantity: 1, price: '28990' }],
  });
  assert.equal(normalized.id, '#URX-9001');
  assert.equal(normalized.region, 'Visayas');
  assert.equal(normalized.status, 'Delivered');
  assert.equal(normalized.customerName, 'Ana Reyes');
  assert.equal(normalized.trackingNumber, 'TRN-1');
  assert.equal(normalized.trackingUrl, 'https://track.transportify.com.ph/TRN-1');
  assert.equal(normalized.refundedPhp, 0);
});

test('normalizeStoreDomain strictly allows *.myshopify.com HTTPS hosts', () => {
  assert.equal(normalizeStoreDomain('uratex-philippines.myshopify.com'), 'uratex-philippines.myshopify.com');
  assert.equal(normalizeStoreDomain('https://URATEX-Philippines.myshopify.com/admin'), 'uratex-philippines.myshopify.com');
  assert.equal(normalizeStoreDomain('http://uratex-philippines.myshopify.com'), null);
  assert.equal(normalizeStoreDomain('https://evil.example.com'), null);
  assert.equal(normalizeStoreDomain('127.0.0.1'), null);
  assert.equal(normalizeStoreDomain('uratex-philippines.myshopify.com:8443'), null);
  assert.equal(normalizeStoreDomain('user@uratex-philippines.myshopify.com'), null);
  assert.equal(normalizeStoreDomain('uratex-philippines.myshopify.com/extra'), null);
});

test('encryptSecretValue and decryptSecretValue round-trip via AES-256-GCM and reject wrong keys', async () => {
  const key = 'test-32-byte-encryption-secret-value';
  const plaintext = 'shpss_super_secret_value_1234';
  const ciphertext = await encryptSecretValue(plaintext, key);
  assert.ok(ciphertext.startsWith('enc:v1:'));
  assert.equal(ciphertext.includes(plaintext), false);

  const decrypted = await decryptSecretValue(ciphertext, key);
  assert.equal(decrypted, plaintext);

  await assert.rejects(() => decryptSecretValue(ciphertext, 'wrong-key'));
  await assert.rejects(() => decryptSecretValue(ciphertext, ''));
  assert.equal(await decryptSecretValue('plain-fallback', ''), 'plain-fallback');
});

test('buildPublicCredentialsStatus masks secret and access token fields', () => {
  const status = buildPublicCredentialsStatus(
    {
      storeUrl: 'uratex-philippines.myshopify.com',
      apiVersion: '2025-01',
      clientId: 'app-client-123',
      clientSecret: 'shpss_verysecret_9876',
      accessToken: 'shpca_abcdef123456',
      tokenScope: 'read_orders,write_fulfillments',
      tokenExpiresIn: 86399,
      tokenExpiresAt: '2026-12-30T00:00:00.000Z',
      tokenGeneratedAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    },
    { d1Bound: true, encryptionEnabled: true, source: 'd1' }
  );

  const serialized = JSON.stringify(status);
  assert.equal(serialized.includes('shpss_verysecret_9876'), false);
  assert.equal(serialized.includes('shpca_abcdef123456'), false);
  assert.equal(status.hasClientSecret, true);
  assert.equal(status.clientSecretLast4, '9876');
  assert.equal(status.hasAccessToken, true);
  assert.equal(status.tokenPrefix, 'shpca_');
  assert.equal(status.tokenLast4, '3456');
  assert.equal(status.encryptionEnabled, true);
});

test('extractNextPageInfo parses valid Shopify rel=next cursors and rejects unsafe links', () => {
  const valid =
    '<https://uratex-philippines.myshopify.com/admin/api/2025-01/orders.json?limit=250&page_info=eyJsYXN0X2lkIjoxfQ>; rel="previous", <https://uratex-philippines.myshopify.com/admin/api/2025-01/orders.json?limit=250&page_info=abc_123-XYZ.456=>; rel="next"';
  assert.equal(extractNextPageInfo(valid), 'abc_123-XYZ.456=');
  assert.equal(
    extractNextPageInfo(
      '<https://uratex-philippines.myshopify.com/admin/api/2025-01/orders.json?limit=250&page_info=ab%2Bcd%2Fef%3D%3D>; rel=next'
    ),
    'ab+cd/ef=='
  );
  assert.equal(
    extractNextPageInfo(
      '<https://evil.example.com/orders.json?page_info=bad>; rel="next"'
    ),
    null
  );
  assert.equal(
    extractNextPageInfo(
      '<https://uratex-philippines.myshopify.com/orders.json?page_info=prevonly>; rel="previous"'
    ),
    null
  );
  assert.equal(extractNextPageInfo(null), null);
});

test('normalizeShopifyProductVariants maps product variants into Uratex inventory items', () => {
  const items = normalizeShopifyProductVariants({
    id: 777,
    title: 'Uratex Orthocare Balance',
    product_type: 'Orthopedic Mattress',
    image: { src: 'https://cdn.shopify.com/s/files/mattress.jpg' },
    variants: [
      { id: 101, sku: 'URX-OCB-Q60', title: 'Queen 60x75', price: '28990.00', inventory_quantity: 14 },
      { id: 102, sku: '', title: 'Default Title', price: '19990.00', inventory_quantity: -3 },
    ],
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].sku, 'URX-OCB-Q60');
  assert.equal(items[0].category, 'Orthocare');
  assert.equal(items[0].onHand, 14);
  assert.equal(items[0].unitPricePhp, 28990);
  assert.equal(items[0].imageUrl, 'https://cdn.shopify.com/s/files/mattress.jpg');
  assert.equal(items[1].sku, 'SHP-102');
  assert.equal(items[1].sizeVariant, 'Standard');
  assert.equal(items[1].onHand, 0);
});

test('normalizeShopifyOrder captures fulfillment status, breakdown, properties, and additional details', () => {
  const normalized = normalizeShopifyOrder({
    id: 33348,
    name: '#33348',
    email: 'mlmlucas@yahoo.com',
    source_name: 'web',
    confirmation_number: 'F8GAE568U',
    checkout_id: 50456857772279,
    subtotal_price: '989.50',
    total_price: '1189.50',
    total_tax: '106.02',
    taxes_included: true,
    financial_status: 'paid',
    fulfillment_status: null,
    note: 'Please deliver to lobby of Dayton 2',
    note_attributes: [{ name: 'Type Of Order', value: 'Shipping' }],
    shipping_lines: [{ title: 'Shipping Fee', price: '200.00' }],
    shipping_address: {
      first_name: 'Lisa',
      last_name: 'Tolentino',
      address1: 'Dayton 2 Unit 4-i',
      city: 'Mandaluyong',
      province: 'NCR',
    },
    line_items: [
      {
        sku: '80137867',
        title: 'Uratex Monoblock Tuff Stool',
        variant_title: 'Marble Beige',
        quantity: 1,
        price: '289.75',
        properties: [{ name: '_odd', value: 'Wed Jan 6' }],
      },
    ],
  });

  assert.equal(normalized.fulfillmentStatus, 'Unfulfilled');
  assert.equal(normalized.subtotalPhp, 989.5);
  assert.equal(normalized.shippingFeePhp, 200);
  assert.equal(normalized.taxPhp, 106.02);
  assert.equal(normalized.taxesIncluded, true);
  assert.equal(normalized.salesChannel, 'Online Store');
  assert.equal(normalized.confirmationNumber, 'F8GAE568U');
  assert.deepEqual(normalized.additionalDetails, [{ name: 'Type Of Order', value: 'Shipping' }]);
  assert.deepEqual(normalized.items[0].properties, [{ name: '_odd', value: 'Wed Jan 6' }]);
  assert.ok(normalized.timeline.length >= 3);
});

test('normalizeShopifyOrderEvent strips unsafe HTML tags and classifies events', async () => {
  const { normalizeShopifyOrderEvent } = await import('./shopify');
  const ev = normalizeShopifyOrderEvent({
    id: 7001,
    verb: 'mail_sent',
    message: 'Order confirmation <a href="javascript:alert(1)">email</a> sent to Lisa.',
    author: 'Shopify',
    created_at: '2026-12-29T12:00:00Z',
  });
  assert.equal(ev.type, 'email');
  assert.equal(ev.message.includes('<a'), false);
  assert.equal(ev.message.includes('javascript:'), false);
  assert.equal(ev.message, 'Order confirmation email sent to Lisa.');
});

test('sanitizeFulfillmentBody validates optional partial lineItems and rejects invalid quantities', () => {
  const res = sanitizeFulfillmentBody({
    courier: 'LBC Express',
    trackingNumber: 'LBC-1234',
    trackingUrl: 'https://tracking.lbcexpress.com/LBC-1234',
    lineItems: [
      { sku: 'URX-OCB-Q60', name: 'Orthocare Balance', quantity: 1.9 },
      { sku: 'BAD-ZERO', name: 'Zero', quantity: 0 },
      { sku: 'BAD-NEG', name: 'Neg', quantity: -2 },
      { sku: '', name: 'No SKU', quantity: 1 },
    ],
  });
  assert.deepEqual(res.lineItems, [
    { sku: 'URX-OCB-Q60', name: 'Orthocare Balance', quantity: 1 },
  ]);
  assert.equal(res.trackingUrl, 'https://tracking.lbcexpress.com/LBC-1234');
});

test('hasReadAllOrdersScope and sanitizeIsoDateParam validate scopes and date filters safely', async () => {
  const { hasReadAllOrdersScope, sanitizeIsoDateParam } = await import('./shopify');
  assert.equal(hasReadAllOrdersScope('read_orders,read_all_orders,read_products'), true);
  assert.equal(hasReadAllOrdersScope('write_orders,read_customers,read_products'), false);
  assert.equal(hasReadAllOrdersScope(''), null);

  assert.equal(sanitizeIsoDateParam('2023-01-01'), '2023-01-01T00:00:00.000Z');
  assert.equal(sanitizeIsoDateParam('2024-06-15T08:30:00Z'), '2024-06-15T08:30:00.000Z');
  assert.equal(sanitizeIsoDateParam('not-a-date'), null);
  assert.equal(sanitizeIsoDateParam('2023-01-01&evil=1'), null);
});



