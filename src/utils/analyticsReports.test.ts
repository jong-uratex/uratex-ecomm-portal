import assert from 'node:assert/strict';
import test from 'node:test';
import { InquiryTicket, InventoryItem, Order, RmaClaim } from '../types/portal';
import {
  buildCustomerInsightsReport,
  buildCustomerServiceReport,
  buildDeliverySlaReport,
  buildFulfillmentSpeedReport,
  buildInventoryForecastReport,
  buildReturnsRmaReport,
  buildSalesRevenueReport,
  filterAnalyticsDataset,
} from './analyticsReports';

const SAMPLE_ORDERS: Order[] = [
  {
    id: '#1001',
    shopifyOrderId: '1001',
    customerName: 'Ana Reyes',
    customerEmail: 'ana@example.ph',
    customerPhone: '09171111111',
    createdAt: '2026-12-20T08:00:00Z',
    deliveredAt: '2026-12-22T08:00:00Z',
    totalPhp: 20000,
    refundedPhp: 2000,
    refunds: [
      {
        id: 'rf-1',
        amountPhp: 2000,
        reason: 'Partial promo adjustment',
        restock: false,
        actor: 'Jenor',
        source: 'workspace',
        createdAt: '2026-12-21T08:00:00Z',
      },
    ],
    paymentMethod: 'GCash',
    paymentStatus: 'partially_refunded',
    status: 'Delivered',
    fulfillmentStatus: 'Fulfilled',
    salesChannel: 'Online Store',
    shippingAddress: 'Makati',
    city: 'Makati',
    region: 'Metro Manila',
    courier: 'Lalamove',
    trackingNumber: 'LLM-1',
    eta: '2 days',
    items: [{ sku: 'SKU-A', name: 'Mattress A', variant: 'Queen', quantity: 1, unitPricePhp: 20000 }],
    notes: [{ id: 'n1', author: 'Clarisse', body: 'Confirmed', createdAt: '2026-12-20T09:00:00Z' }],
    tags: [],
    timeline: [
      {
        id: 'tl1',
        type: 'fulfillment',
        message: 'Fulfilled',
        author: 'Clarisse',
        timestamp: '2026-12-20T14:00:00Z',
      },
    ],
    trackingHistory: [
      { id: 'tr1', stage: 'Delivered', location: 'Makati', timestamp: '2026-12-22T08:00:00Z', detail: 'OK' },
    ],
    source: 'workspace',
  },
  {
    id: '#1002',
    shopifyOrderId: '1002',
    customerName: 'Ana Reyes',
    customerEmail: 'ana@example.ph',
    customerPhone: '09171111111',
    createdAt: '2025-06-10T08:00:00Z',
    totalPhp: 15000,
    refundedPhp: 0,
    paymentMethod: 'COD',
    paymentStatus: 'paid',
    status: 'Shipped',
    fulfillmentStatus: 'Fulfilled',
    salesChannel: 'Shopee',
    shippingAddress: 'Cebu',
    city: 'Cebu City',
    region: 'Visayas',
    courier: 'Transportify',
    trackingNumber: 'TRN-2',
    eta: '5 days',
    trackingException: {
      code: 'Courier Delay',
      note: 'Weather delay',
      flaggedAt: '2025-06-14T00:00:00Z',
      flaggedBy: 'Ops',
    },
    items: [{ sku: 'SKU-B', name: 'Pillow B', variant: 'Std', quantity: 3, unitPricePhp: 5000 }],
    notes: [],
    tags: ['VIP'],
    timeline: [],
    trackingHistory: [],
    source: 'workspace',
  },
  {
    id: '#1003',
    shopifyOrderId: '1003',
    customerName: 'Ben Cruz',
    customerEmail: 'ben@example.ph',
    customerPhone: '09172222222',
    createdAt: '2026-12-25T08:00:00Z',
    totalPhp: 10000,
    paymentMethod: 'Card',
    paymentStatus: 'paid',
    status: 'Processing',
    fulfillmentStatus: 'Unfulfilled',
    salesChannel: 'Online Store',
    shippingAddress: 'QC',
    city: 'Quezon City',
    region: 'Metro Manila',
    courier: 'Uratex Dedicated Fleet',
    trackingNumber: '',
    eta: 'Pending',
    items: [{ sku: 'SKU-A', name: 'Mattress A', variant: 'Queen', quantity: 1, unitPricePhp: 10000 }],
    notes: [],
    tags: [],
    timeline: [],
    trackingHistory: [],
    source: 'workspace',
  },
  {
    id: '#1004',
    shopifyOrderId: '1004',
    customerName: 'Old Cancel',
    customerEmail: 'cancel@example.ph',
    customerPhone: '09173333333',
    createdAt: '2026-12-26T08:00:00Z',
    totalPhp: 8000,
    paymentMethod: 'COD',
    paymentStatus: 'refunded',
    status: 'Cancelled',
    fulfillmentStatus: 'Restocked',
    salesChannel: 'Online Store',
    shippingAddress: 'Manila',
    city: 'Manila',
    region: 'Metro Manila',
    courier: 'Lalamove',
    trackingNumber: '',
    eta: 'Cancelled',
    items: [{ sku: 'SKU-A', name: 'Mattress A', variant: 'Queen', quantity: 1, unitPricePhp: 8000 }],
    notes: [],
    tags: [],
    timeline: [],
    trackingHistory: [],
    source: 'workspace',
  },
];

const SAMPLE_INQUIRIES: InquiryTicket[] = [
  {
    id: 'TKT-1',
    orderId: '#1001',
    customerName: 'Ana Reyes',
    customerEmail: 'ana@example.ph',
    channel: 'Messenger',
    category: 'Order Tracking',
    subject: 'ETA?',
    status: 'Resolved',
    priority: 'Normal',
    assignee: 'Clarisse',
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T12:00:00Z',
    resolvedAt: '2026-12-20T12:00:00Z',
    slaTargetHours: 12,
    messages: [
      { id: 'm1', senderName: 'Ana', senderRole: 'customer', body: 'Hi', createdAt: '2026-12-20T10:00:00Z' },
      { id: 'm2', senderName: 'Clarisse', senderRole: 'agent', body: 'On the way', createdAt: '2026-12-20T11:00:00Z' },
    ],
  },
  {
    id: 'TKT-2',
    orderId: '#1002',
    customerName: 'Ana Reyes',
    customerEmail: 'ana@example.ph',
    channel: 'Email',
    category: 'Warranty Claim',
    subject: 'Delay',
    status: 'Open',
    priority: 'Urgent',
    assignee: 'Miguel',
    createdAt: '2025-06-14T10:00:00Z',
    updatedAt: '2025-06-14T10:00:00Z',
    slaTargetHours: 4,
    messages: [],
  },
];

const SAMPLE_RMAS: RmaClaim[] = [
  {
    id: 'RMA-1',
    orderId: '#1002',
    customerName: 'Ana Reyes',
    customerEmail: 'ana@example.ph',
    sku: 'SKU-B',
    productName: 'Pillow B',
    type: 'Transit Defect',
    status: 'Approved',
    reason: 'Damaged box',
    replacementOrderId: '#URX-RPL-1',
    resolutionNotes: 'Approve',
    assignee: 'Clarisse',
    createdAt: '2025-06-15T00:00:00Z',
    updatedAt: '2025-06-15T00:00:00Z',
  },
];

const SAMPLE_INVENTORY: InventoryItem[] = [
  {
    sku: 'SKU-A',
    name: 'Mattress A',
    category: 'Orthocare',
    sizeVariant: 'Queen',
    warehouse: 'Valenzuela Main Hub',
    onHand: 10,
    reserved: 2,
    reorderPoint: 15,
    unitPricePhp: 20000,
    lastRestocked: '2026-12-01T00:00:00Z',
  },
  {
    sku: 'SKU-B',
    name: 'Pillow B',
    category: 'Pillows & Accessories',
    sizeVariant: 'Std',
    warehouse: 'Mandaue Cebu Hub',
    onHand: 0,
    reserved: 0,
    reorderPoint: 10,
    unitPricePhp: 5000,
    lastRestocked: '2026-11-01T00:00:00Z',
  },
];

test('filterAnalyticsDataset filters by year and region', () => {
  const yr2025 = filterAnalyticsDataset(SAMPLE_ORDERS, SAMPLE_INQUIRIES, SAMPLE_RMAS, {
    preset: '2025',
    region: 'All',
  });
  assert.equal(yr2025.orders.length, 1);
  assert.equal(yr2025.orders[0].id, '#1002');
  assert.equal(yr2025.inquiries.length, 1);
  assert.equal(yr2025.rmaClaims.length, 1);

  const mmOnly = filterAnalyticsDataset(SAMPLE_ORDERS, SAMPLE_INQUIRIES, SAMPLE_RMAS, {
    preset: 'all',
    region: 'Metro Manila',
  });
  assert.equal(mmOnly.orders.length, 3);
  assert.equal(mmOnly.inquiries.length, 1);
  assert.equal(mmOnly.rmaClaims.length, 0);
});

test('buildSalesRevenueReport computes gross, net, refunds, AOV, and product mix', () => {
  const report = buildSalesRevenueReport(SAMPLE_ORDERS);
  assert.equal(report.validOrdersCount, 3);
  assert.equal(report.cancelledOrdersCount, 1);
  assert.equal(report.grossRevenuePhp, 45000);
  assert.equal(report.refundedPhp, 2000);
  assert.equal(report.netRevenuePhp, 43000);
  assert.equal(report.avgOrderValuePhp, 15000);
  assert.equal(report.byYear.length, 2);
  assert.equal(report.products[0].sku, 'SKU-A');
  assert.equal(report.products[0].unitsSold, 2);
});

test('buildFulfillmentSpeedReport tracks full open queue and response buckets', () => {
  const nowMs = new Date('2026-12-28T08:00:00Z').getTime();
  const report = buildFulfillmentSpeedReport(SAMPLE_ORDERS, SAMPLE_INQUIRIES, nowMs);
  assert.equal(report.fullOpenQueue.length, 1);
  assert.equal(report.fullOpenQueue[0].orderId, '#1003');
  assert.equal(report.fullOpenQueue[0].isOverdue, true);
  assert.ok(report.responseBuckets.reduce((s, b) => s + b.count, 0) >= 1);
  assert.equal(report.byDayOfWeek.length, 7);
});

test('buildDeliverySlaReport aggregates courier metrics and open exceptions', () => {
  const nowMs = new Date('2026-12-28T08:00:00Z').getTime();
  const report = buildDeliverySlaReport(SAMPLE_ORDERS, nowMs);
  assert.equal(report.totalShipments, 3);
  assert.equal(report.totalDelivered, 1);
  assert.equal(report.overallOnTimePct, 100);
  assert.equal(report.openExceptionsCount, 1);
  assert.equal(report.exceptionsByCode[0].code, 'Courier Delay');
});

test('buildCustomerServiceReport calculates SLA compliance, aging, and agent scorecard', () => {
  const nowMs = new Date('2026-12-28T08:00:00Z').getTime();
  const report = buildCustomerServiceReport(SAMPLE_INQUIRIES, nowMs);
  assert.equal(report.total, 2);
  assert.equal(report.openCount, 1);
  assert.equal(report.resolvedCount, 1);
  assert.equal(report.breachedCount, 1);
  assert.equal(report.avgResolutionHours, 2);
  assert.equal(report.avgFirstReplyHours, 1);
  assert.equal(report.byAgent.length, 2);
});

test('buildInventoryForecastReport computes hub value and full reorder rows', () => {
  const report = buildInventoryForecastReport(SAMPLE_INVENTORY, SAMPLE_ORDERS);
  assert.equal(report.totalSkus, 2);
  assert.equal(report.totalUnitsOnHand, 10);
  assert.equal(report.totalStockValuePhp, 200000);
  assert.equal(report.outOfStockCount, 1);
  assert.equal(report.lowStockCount, 1);
  assert.equal(report.forecast.length, 2);
  assert.equal(report.byHub.length, 2);
});

test('buildReturnsRmaReport and buildCustomerInsightsReport aggregate accurately', () => {
  const rma = buildReturnsRmaReport(SAMPLE_RMAS, SAMPLE_ORDERS);
  assert.equal(rma.totalClaims, 1);
  assert.equal(rma.approvalRatePct, 100);
  assert.equal(rma.replacementsCreated, 1);
  assert.equal(rma.totalRefundedPhp, 2000);
  assert.equal(rma.refundReasons[0].reason, 'Partial promo adjustment');

  const cust = buildCustomerInsightsReport(SAMPLE_ORDERS, SAMPLE_INQUIRIES, SAMPLE_RMAS);
  assert.equal(cust.totalBuyers, 2);
  assert.equal(cust.repeatBuyersCount, 1);
  assert.equal(cust.repeatRatePct, 50);
  assert.equal(cust.vipCount, 1);
  assert.equal(cust.repeatIssueCount, 1);
});
