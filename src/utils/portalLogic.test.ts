import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyStockAdjustment,
  buildCsvDocument,
  buildDailyOrderSeries,
  buildInventoryCategoryStats,
  calculateAverageResolutionHours,
  calculateDashboardKpis,
  escapeCsvCell,
  filterInquiries,
  filterOrders,
  getAvailableStock,
  getStockHealth,
} from './portalLogic';
import { INITIAL_INQUIRIES, INITIAL_INVENTORY, INITIAL_ORDERS } from '../data/seedData';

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

test('buildDailyOrderSeries and buildInventoryCategoryStats aggregate without empty gaps', () => {
  const series7 = buildDailyOrderSeries(INITIAL_ORDERS, 7);
  assert.equal(series7.length, 7);
  assert.ok(series7.every((pt) => pt.orders > 0 && pt.revenuePhp > 0));

  const cats = buildInventoryCategoryStats(INITIAL_INVENTORY);
  assert.ok(cats.length >= 4);
  assert.ok(cats.every((c) => c.onHand >= c.available));
});

test('escapeCsvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"');
  assert.equal(escapeCsvCell('Hello "World"'), '"Hello ""World"""');
  const csv = buildCsvDocument(['Order', 'Note'], [['#URX-1', '+cmd|calc']]);
  assert.ok(csv.includes('"\'+cmd|calc"'));
});
