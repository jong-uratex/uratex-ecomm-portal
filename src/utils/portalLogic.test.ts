import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAuditCommit,
  applyOrderRefund,
  applyStockAdjustment,
  autoEscalateOverdueTickets,
  buildCourierRegionSla,
  buildCsvDocument,
  buildCustomerDirectory,
  buildDailyOrderSeries,
  buildDispatchManifestRows,
  buildInventoryCategoryStats,
  buildOrderTimeline,
  buildShiftSummaryCsv,
  buildSkuReorderForecast,
  buildTicketBreakdowns,
  calculateAverageResolutionHours,
  calculateDashboardKpis,
  calculateOrderBreakdown,
  calculateOrderFulfillmentAnalytics,
  calculateRefundSummary,
  calculateSlaState,
  computeAuditVariances,
  escapeCsvCell,
  filterInquiries,
  filterOrders,
  formatDurationHours,
  getAvailableStock,
  getFulfillmentStatus,
  getOrderSlaInfo,
  getStockHealth,
  groupTimelineByDate,
} from './portalLogic';
import {
  createInitialPortalState,
  INITIAL_CUSTOMER_NOTES,
  INITIAL_INQUIRIES,
  INITIAL_INVENTORY,
  INITIAL_ORDERS,
  INITIAL_RMA_CLAIMS,
} from '../data/seedData';
import { addSampleData, countSampleData, removeSampleData } from './storage';

test('getStockHealth classifies Out of Stock, Low Stock, and In Stock accurately', () => {
  assert.equal(getStockHealth({ onHand: 0, reorderPoint: 10 }), 'Out of Stock');
  assert.equal(getStockHealth({ onHand: 10, reorderPoint: 10 }), 'Low Stock');
  assert.equal(getStockHealth({ onHand: 5, reorderPoint: 12 }), 'Low Stock');
  assert.equal(getStockHealth({ onHand: 25, reorderPoint: 12 }), 'In Stock');
});

test('getAvailableStock never returns negative values', () => {
  assert.equal(getAvailableStock({ onHand: 18, reserved: 6 }), 12);
  assert.equal(getAvailableStock({ onHand: 0, reserved: 3 }), 0);
});

test('applyStockAdjustment updates stock level and prevents negative inventory', () => {
  const increased = applyStockAdjustment(INITIAL_INVENTORY, 'URX-OCB-Q60', 15, '2026-12-28T10:00:00Z');
  assert.ok(increased);
  assert.equal(increased.previousQty, 18);
  assert.equal(increased.newQty, 33);
  const updatedItem = increased.updatedItems.find((i) => i.sku === 'URX-OCB-Q60');
  assert.equal(updatedItem?.onHand, 33);

  const clamped = applyStockAdjustment(INITIAL_INVENTORY, 'URX-OCB-K72', -50, '2026-12-28T10:00:00Z');
  assert.ok(clamped);
  assert.equal(clamped.newQty, 0);
});

test('calculateRefundSummary and applyOrderRefund handle partial and full refunds safely', () => {
  const baseOrder = INITIAL_ORDERS[0]; // total 31480
  assert.deepEqual(calculateRefundSummary(baseOrder), {
    refundedPhp: 0,
    remainingPhp: 31480,
    isFullyRefunded: false,
  });

  const partial = applyOrderRefund(baseOrder, 2490, 'Pillow return', true, 'Jenor', 'workspace', '2026-12-28T12:00:00Z');
  assert.equal(partial.paymentStatus, 'partially_refunded');
  assert.equal(partial.refundedPhp, 2490);
  assert.equal(partial.refunds?.length, 1);

  const full = applyOrderRefund(partial, 999999, 'Remaining balance', false, 'Jenor', 'shopify', '2026-12-28T13:00:00Z');
  assert.equal(full.paymentStatus, 'refunded');
  assert.equal(full.refundedPhp, baseOrder.totalPhp);
  assert.equal(calculateRefundSummary(full).isFullyRefunded, true);
});

test('calculateSlaState and autoEscalateOverdueTickets detect and escalate breached tickets', () => {
  const nowIso = '2026-12-28T20:00:00Z';
  const nowMs = new Date(nowIso).getTime();

  const breached = calculateSlaState(INITIAL_INQUIRIES[0], nowMs); // TKT-2041 created 03:45Z, 4h SLA
  assert.equal(breached.state, 'Breached');
  assert.ok(breached.label.includes('overdue'));

  const resolved = calculateSlaState(
    INITIAL_INQUIRIES.find((t) => t.status === 'Resolved')!,
    nowMs
  );
  assert.equal(resolved.state, 'Resolved');

  const { updatedInquiries, escalatedCount } = autoEscalateOverdueTickets(INITIAL_INQUIRIES, nowIso);
  assert.ok(escalatedCount >= 2);
  const t2034 = updatedInquiries.find((t) => t.id === 'TKT-2034');
  assert.equal(t2034?.priority, 'Urgent');
  assert.ok(t2034?.escalatedAt);
});

test('buildCustomerDirectory aggregates orders, LTV, tickets, RMAs, and repeat-issue flags', () => {
  const directory = buildCustomerDirectory(
    INITIAL_ORDERS,
    INITIAL_INQUIRIES,
    INITIAL_RMA_CLAIMS,
    INITIAL_CUSTOMER_NOTES
  );
  assert.ok(directory.length >= 10);
  const camille = directory.find((c) => c.email === 'camille.soriano@hey.com');
  assert.ok(camille);
  assert.equal(camille.rmaCount >= 1, true);
  assert.equal(camille.repeatIssueFlag, true);
});

test('computeAuditVariances and applyAuditCommit calculate unit/value variance and commit counts', () => {
  const sample = INITIAL_INVENTORY.slice(0, 2); // Q60: 18, K72: 7
  const report = computeAuditVariances(sample, { 'URX-OCB-Q60': 16, 'URX-OCB-K72': 9 });
  assert.equal(report.totalVarianceUnits, 0);
  assert.equal(report.lines[0].varianceUnits, -2);
  assert.equal(report.lines[0].varianceValuePhp, -2 * sample[0].unitPricePhp);
  assert.equal(report.lines[1].varianceUnits, 2);

  const committed = applyAuditCommit(sample, report.lines, '2026-12-28T15:00:00Z');
  assert.equal(committed[0].onHand, 16);
  assert.equal(committed[1].onHand, 9);
});

test('filterOrders matches by order ID, customer name, tracking number, status, and region', () => {
  const byId = filterOrders(INITIAL_ORDERS, '10482', 'All');
  assert.equal(byId.length, 1);
  assert.equal(byId[0].customerName, 'Juan Dela Cruz');

  const byCustomer = filterOrders(INITIAL_ORDERS, 'bautista', 'Shipped', 'Visayas');
  assert.equal(byCustomer.length, 1);
  assert.equal(byCustomer[0].id, '#URX-10480');

  const byTracking = filterOrders(INITIAL_ORDERS, 'TRN-CEB-77120', 'All');
  assert.equal(byTracking.length, 1);
});

test('filterInquiries filters by status, priority, and text query', () => {
  const urgentOpen = filterInquiries(INITIAL_INQUIRIES, '', 'Open', 'Urgent');
  assert.equal(urgentOpen.length, 1);
  assert.equal(urgentOpen[0].id, 'TKT-2041');

  const searchMatch = filterInquiries(INITIAL_INQUIRIES, 'warranty', 'All');
  assert.equal(searchMatch.length, 1);
  assert.equal(searchMatch[0].id, 'TKT-2036');
});

test('calculateAverageResolutionHours computes average across resolved tickets only', () => {
  const avg = calculateAverageResolutionHours(INITIAL_INQUIRIES);
  assert.equal(avg > 0, true);
  assert.equal(avg, 2.3);
});

test('calculateDashboardKpis returns consistent operational totals', () => {
  const kpis = calculateDashboardKpis(INITIAL_ORDERS, INITIAL_INQUIRIES, INITIAL_INVENTORY);
  assert.equal(kpis.openOrders, 3); // 1 Pending + 2 Processing
  assert.equal(kpis.inTransitOrders, 2);
  assert.equal(kpis.openInquiries, 5);
  assert.equal(kpis.outOfStockSkus, 1);
  assert.equal(kpis.lowStockSkus, 7);
  assert.equal(kpis.avgResolutionHours, 2.3);
});

test('analytics helpers compute daily series, courier SLA, SKU forecast, and ticket breakdowns', () => {
  const series7 = buildDailyOrderSeries(INITIAL_ORDERS, 7);
  assert.equal(series7.length, 7);
  assert.ok(series7.every((pt) => pt.orders >= 0 && pt.revenuePhp >= 0));
  assert.ok(series7.reduce((sum, pt) => sum + pt.orders, 0) > 0);

  const emptySeries7 = buildDailyOrderSeries([], 7);
  assert.equal(emptySeries7.length, 7);
  assert.ok(emptySeries7.every((pt) => pt.orders === 0 && pt.revenuePhp === 0));

  const cats = buildInventoryCategoryStats(INITIAL_INVENTORY);
  assert.ok(cats.length >= 4);
  assert.ok(cats.every((c) => c.onHand >= c.available));

  const sla = buildCourierRegionSla(INITIAL_ORDERS);
  assert.equal(sla.length, 4);
  assert.ok(sla.every((r) => r.onTimePct >= 0 && r.onTimePct <= 100));

  const forecast = buildSkuReorderForecast(INITIAL_INVENTORY, INITIAL_ORDERS);
  assert.equal(forecast.length, INITIAL_INVENTORY.length);
  assert.equal(forecast[0].daysRemaining, 0); // out-of-stock SKU floats to top

  const breakdowns = buildTicketBreakdowns(INITIAL_INQUIRIES);
  assert.ok(breakdowns.byChannel.length >= 4);
  assert.ok(breakdowns.byCategory.length >= 4);

  const manifest = buildDispatchManifestRows(INITIAL_ORDERS.slice(0, 2));
  assert.equal(manifest.length, 2);

  const shiftCsv = buildShiftSummaryCsv(
    INITIAL_ORDERS,
    INITIAL_INQUIRIES,
    INITIAL_INVENTORY,
    INITIAL_RMA_CLAIMS,
    '2026-12-28T20:00:00Z'
  );
  assert.ok(shiftCsv.includes('Breached SLA Tickets'));
});

test('escapeCsvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"');
  assert.equal(escapeCsvCell('Hello "World"'), '"Hello ""World"""');
  const csv = buildCsvDocument(['Order', 'Note'], [['#URX-1', '+cmd|calc']]);
  assert.ok(csv.includes('"\'+cmd|calc"'));
});

test('sample data helpers remove only sample rows and re-add without duplicates', () => {
  const initial = createInitialPortalState();
  const withLiveOrder = {
    ...initial,
    orders: [
      { ...initial.orders[0], id: '#LIVE-9001', source: 'shopify' as const },
      ...initial.orders,
    ],
    cannedReplies: [
      ...initial.cannedReplies,
      {
        id: 'tpl-custom-1',
        title: 'Custom Reply',
        category: 'Order Tracking' as const,
        body: 'Custom team message',
      },
    ],
  };

  const beforeSummary = countSampleData(withLiveOrder);
  assert.equal(beforeSummary.missing, 0);
  assert.equal(beforeSummary.orders, initial.orders.length);

  const cleared = removeSampleData(withLiveOrder);
  assert.equal(countSampleData(cleared).total, 0);
  assert.equal(cleared.orders.length, 1);
  assert.equal(cleared.orders[0].id, '#LIVE-9001');
  assert.equal(cleared.cannedReplies.length, 1);
  assert.equal(cleared.cannedReplies[0].id, 'tpl-custom-1');
  assert.equal(cleared.inventory.length, 0);

  const readded = addSampleData(cleared);
  assert.equal(countSampleData(readded).missing, 0);
  assert.equal(readded.orders.length, initial.orders.length + 1);
  assert.equal(readded.cannedReplies.length, initial.cannedReplies.length + 1);

  // Calling addSampleData a second time does not duplicate rows
  const readdedAgain = addSampleData(readded);
  assert.equal(readdedAgain.orders.length, readded.orders.length);
  assert.equal(readdedAgain.inventory.length, readded.inventory.length);
});

test('getFulfillmentStatus derives status accurately and filterOrders filters by fulfillment', () => {
  assert.equal(getFulfillmentStatus({ status: 'Processing', paymentStatus: 'paid' }), 'Unfulfilled');
  assert.equal(getFulfillmentStatus({ status: 'Shipped', paymentStatus: 'paid' }), 'Fulfilled');
  assert.equal(getFulfillmentStatus({ status: 'Delivered', paymentStatus: 'paid' }), 'Fulfilled');
  assert.equal(getFulfillmentStatus({ status: 'Returned', paymentStatus: 'refunded' }), 'Restocked');
  assert.equal(
    getFulfillmentStatus({
      status: 'Processing',
      paymentStatus: 'paid',
      fulfillmentStatus: 'Partially fulfilled',
    }),
    'Partially fulfilled'
  );

  const unfulfilledOnly = filterOrders(INITIAL_ORDERS, '', 'All', 'All', 'Unfulfilled');
  assert.ok(unfulfilledOnly.every((o) => getFulfillmentStatus(o) === 'Unfulfilled'));
  const fulfilledOnly = filterOrders(INITIAL_ORDERS, '', 'All', 'All', 'Fulfilled');
  assert.ok(fulfilledOnly.every((o) => getFulfillmentStatus(o) === 'Fulfilled'));
});

test('calculateOrderBreakdown and buildOrderTimeline produce accurate totals and sorted groups', () => {
  const order = {
    ...INITIAL_ORDERS[0],
    subtotalPhp: 989.5,
    shippingFeePhp: 200,
    totalPhp: 1189.5,
    taxPhp: 106.02,
    taxesIncluded: true,
    confirmationNumber: 'F8GAE568U',
    salesChannel: 'Online Store',
    timeline: [
      {
        id: 'ev-comment-1',
        type: 'comment' as const,
        message: 'Called customer to confirm lobby drop-off.',
        author: 'CS Agent',
        timestamp: '2026-12-29T10:00:00.000Z',
        source: 'workspace' as const,
      },
    ],
  };

  const breakdown = calculateOrderBreakdown(order);
  assert.equal(breakdown.subtotalPhp, 989.5);
  assert.equal(breakdown.shippingFeePhp, 200);
  assert.equal(breakdown.taxPhp, 106.02);
  assert.equal(breakdown.totalPhp, 1189.5);

  const timeline = buildOrderTimeline(order, [
    {
      id: 'shp-ev-99',
      type: 'email',
      message: 'Order confirmation email was sent.',
      author: 'Shopify',
      timestamp: '2026-12-29T08:00:00.000Z',
      source: 'shopify',
    },
  ]);
  assert.ok(timeline.length >= 3);
  assert.equal(timeline[0].id, 'ev-comment-1');
  assert.ok(timeline.some((e) => e.message.includes('F8GAE568U')));
  assert.ok(timeline.some((e) => e.id === 'shp-ev-99'));

  const groups = groupTimelineByDate(timeline, new Date('2026-12-29T12:00:00.000Z').getTime());
  assert.equal(groups[0].label, 'Today');
});

test('getOrderSlaInfo, formatDurationHours, and calculateOrderFulfillmentAnalytics compute SLA and CS speed metrics', () => {
  assert.equal(formatDurationHours(0.5), '30m');
  assert.equal(formatDurationHours(4.2), '4.2h');
  assert.equal(formatDurationHours(72), '3.0d');
  assert.equal(formatDurationHours(null), '—');

  const nowMs = new Date('2026-12-30T12:00:00.000Z').getTime();
  const baseOrder = INITIAL_ORDERS[0];
  const overdueOrder = {
    ...baseOrder,
    id: '#URX-TEST-1',
    region: 'Metro Manila' as const,
    status: 'Processing' as const,
    fulfillmentStatus: 'Unfulfilled' as const,
    createdAt: '2026-12-27T00:00:00.000Z',
    deliveredAt: undefined,
    trackingException: undefined,
    notes: [
      {
        id: 'n1',
        author: 'Ana Reyes',
        body: 'Called customer to confirm schedule.',
        createdAt: '2026-12-27T02:00:00.000Z',
      },
    ],
    timeline: [],
    fulfillments: [],
  };
  assert.equal(getOrderSlaInfo(overdueOrder, nowMs).state, 'Overdue');

  const flaggedOrder = {
    ...overdueOrder,
    id: '#URX-TEST-2',
    trackingException: {
      code: 'Address Issue' as const,
      note: 'Missing unit number',
      flaggedAt: '2026-12-29T01:00:00.000Z',
      flaggedBy: 'Ana Reyes',
    },
  };
  assert.equal(getOrderSlaInfo(flaggedOrder, nowMs).state, 'Exception');

  const fulfilledOrder = {
    ...baseOrder,
    id: '#URX-TEST-3',
    status: 'Shipped' as const,
    fulfillmentStatus: 'Fulfilled' as const,
    createdAt: '2026-12-29T00:00:00.000Z',
    notes: [],
    timeline: [
      {
        id: 'tl1',
        type: 'fulfillment' as const,
        message: 'Fulfilled',
        author: 'Ben Cruz',
        timestamp: '2026-12-29T06:00:00.000Z',
      },
    ],
    fulfillments: [
      {
        id: 'f1',
        createdAt: '2026-12-29T06:00:00.000Z',
        courier: 'LBC Express',
        trackingNumber: 'LBC-1',
        notifyCustomer: true,
        fulfilledBy: 'Ben Cruz',
        items: [{ sku: 'SKU-1', name: 'Mattress', quantity: 1 }],
      },
    ],
  };

  const analytics = calculateOrderFulfillmentAnalytics(
    [overdueOrder, fulfilledOrder],
    [],
    nowMs
  );
  assert.equal(analytics.measuredFulfilledCount, 1);
  assert.equal(analytics.avgFulfillHours, 6);
  assert.equal(analytics.within24hPct, 100);
  assert.equal(analytics.measuredResponseCount, 2);
  assert.equal(analytics.avgFirstResponseHours, 4);
  assert.equal(analytics.slowestOpen.length, 1);
  assert.equal(analytics.slowestOpen[0].orderId, '#URX-TEST-1');
  assert.ok(analytics.byAgent.some((a) => a.agent === 'Ben Cruz' && a.fulfilledCount === 1));
});


