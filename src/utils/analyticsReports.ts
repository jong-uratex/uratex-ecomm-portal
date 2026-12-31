import {
  DeliveryRegion,
  InquiryTicket,
  InventoryItem,
  Order,
  RmaClaim,
  WarehouseHub,
} from '../types/portal';
import {
  buildCourierRegionSla,
  buildInventoryCategoryStats,
  buildSkuReorderForecast,
  calculateOrderFulfillmentAnalytics,
  calculateSlaState,
  getAvailableStock,
  getFulfillmentStatus,
  getOrderSlaInfo,
  getStockHealth,
} from './portalLogic';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type AnalyticsReportId =
  | 'overview'
  | 'sales'
  | 'fulfillment'
  | 'delivery'
  | 'support'
  | 'inventory'
  | 'returns'
  | 'customers';

export type AnalyticsDatePreset =
  | '7d'
  | '30d'
  | '90d'
  | 'ytd'
  | '2026'
  | '2025'
  | '2024'
  | '2023'
  | 'all'
  | 'custom';

export interface AnalyticsFilters {
  preset: AnalyticsDatePreset;
  region: DeliveryRegion | 'All';
  customStart?: string;
  customEnd?: string;
}

export interface AnalyticsReportMeta {
  id: AnalyticsReportId;
  label: string;
  shortLabel: string;
  description: string;
}

export const ANALYTICS_REPORTS: AnalyticsReportMeta[] = [
  {
    id: 'overview',
    label: 'Executive Summary',
    shortLabel: 'Summary',
    description: 'Cross-functional KPIs, revenue & fulfillment trends, and report directory',
  },
  {
    id: 'sales',
    label: 'Sales & Revenue',
    shortLabel: 'Sales',
    description: 'Gross vs net revenue, AOV, refunds, channels, payments, and SKU sales',
  },
  {
    id: 'fulfillment',
    label: 'Fulfillment Speed',
    shortLabel: 'Fulfillment',
    description: 'CS first-response time, dispatch turnaround, agent scorecards, and open queue',
  },
  {
    id: 'delivery',
    label: 'Courier & Delivery SLA',
    shortLabel: 'Delivery SLA',
    description: 'Courier scorecards, regional SLA compliance, exceptions, and overdue shipments',
  },
  {
    id: 'support',
    label: 'Customer Service',
    shortLabel: 'CS Tickets',
    description: 'Inquiry SLA compliance, backlog aging, channel/category mix, and agent workload',
  },
  {
    id: 'inventory',
    label: 'Inventory & Reorder',
    shortLabel: 'Inventory',
    description: 'Stock valuation, hub coverage, category mix, and full SKU reorder forecast',
  },
  {
    id: 'returns',
    label: 'Returns, Refunds & RMA',
    shortLabel: 'Returns & RMA',
    description: 'Claim funnel, warranty/defect breakdown, top returned SKUs, and refund reasons',
  },
  {
    id: 'customers',
    label: 'Customer Insights',
    shortLabel: 'Customers',
    description: 'Repeat purchase rate, LTV tiers, VIP density, and top spending customers',
  },
];

export function resolveDateBounds(
  filters: AnalyticsFilters,
  orders: Order[],
  inquiries: InquiryTicket[],
  rmaClaims: RmaClaim[]
): { startMs: number | null; endMs: number | null; label: string; availableYears: string[] } {
  const yearSet = new Set<string>();
  let latestMs = Date.now();
  const trackIso = (iso?: string) => {
    if (!iso) return;
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return;
    yearSet.add(iso.slice(0, 4));
    if (ms > latestMs) latestMs = ms;
  };
  for (const o of orders) trackIso(o.createdAt);
  for (const t of inquiries) trackIso(t.createdAt);
  for (const r of rmaClaims) trackIso(r.createdAt);
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  if (filters.preset === 'all') {
    return { startMs: null, endMs: null, label: 'All time', availableYears };
  }
  if (filters.preset === '7d') {
    return {
      startMs: latestMs - 7 * DAY_MS,
      endMs: latestMs + DAY_MS,
      label: 'Last 7 days',
      availableYears,
    };
  }
  if (filters.preset === '30d') {
    return {
      startMs: latestMs - 30 * DAY_MS,
      endMs: latestMs + DAY_MS,
      label: 'Last 30 days',
      availableYears,
    };
  }
  if (filters.preset === '90d') {
    return {
      startMs: latestMs - 90 * DAY_MS,
      endMs: latestMs + DAY_MS,
      label: 'Last 90 days',
      availableYears,
    };
  }
  if (filters.preset === 'ytd') {
    const refYear = new Date(latestMs).getUTCFullYear();
    return {
      startMs: Date.UTC(refYear, 0, 1),
      endMs: latestMs + DAY_MS,
      label: `YTD ${refYear}`,
      availableYears,
    };
  }
  if (/^\d{4}$/.test(filters.preset)) {
    const yr = Number(filters.preset);
    return {
      startMs: Date.UTC(yr, 0, 1),
      endMs: Date.UTC(yr, 11, 31, 23, 59, 59, 999),
      label: filters.preset,
      availableYears,
    };
  }
  if (filters.preset === 'custom') {
    const startMs = filters.customStart ? new Date(`${filters.customStart}T00:00:00Z`).getTime() : null;
    const endMs = filters.customEnd ? new Date(`${filters.customEnd}T23:59:59.999Z`).getTime() : null;
    const safeStart = startMs !== null && Number.isFinite(startMs) ? startMs : null;
    const safeEnd = endMs !== null && Number.isFinite(endMs) ? endMs : null;
    const label =
      filters.customStart && filters.customEnd
        ? `${filters.customStart} to ${filters.customEnd}`
        : filters.customStart
          ? `From ${filters.customStart}`
          : filters.customEnd
            ? `Through ${filters.customEnd}`
            : 'Custom range';
    return { startMs: safeStart, endMs: safeEnd, label, availableYears };
  }

  return { startMs: null, endMs: null, label: 'All time', availableYears };
}

function inDateRange(iso: string | undefined, startMs: number | null, endMs: number | null): boolean {
  if (startMs === null && endMs === null) return true;
  if (!iso) return false;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return false;
  if (startMs !== null && ms < startMs) return false;
  if (endMs !== null && ms > endMs) return false;
  return true;
}

export function filterAnalyticsDataset(
  orders: Order[],
  inquiries: InquiryTicket[],
  rmaClaims: RmaClaim[],
  filters: AnalyticsFilters
) {
  const bounds = resolveDateBounds(filters, orders, inquiries, rmaClaims);
  const regionByOrderId = new Map<string, DeliveryRegion>();
  for (const o of orders) regionByOrderId.set(o.id.toLowerCase(), o.region);

  const filteredOrders = orders.filter((o) => {
    if (filters.region !== 'All' && o.region !== filters.region) return false;
    return inDateRange(o.createdAt, bounds.startMs, bounds.endMs);
  });

  const filteredInquiries = inquiries.filter((t) => {
    if (filters.region !== 'All') {
      const ordRegion = t.orderId ? regionByOrderId.get(t.orderId.toLowerCase()) : undefined;
      if (ordRegion && ordRegion !== filters.region) return false;
      if (!ordRegion) return false;
    }
    return inDateRange(t.createdAt, bounds.startMs, bounds.endMs);
  });

  const filteredRmas = rmaClaims.filter((r) => {
    if (filters.region !== 'All') {
      const ordRegion = regionByOrderId.get(r.orderId.toLowerCase());
      if (ordRegion && ordRegion !== filters.region) return false;
      if (!ordRegion) return false;
    }
    return inDateRange(r.createdAt, bounds.startMs, bounds.endMs);
  });

  return {
    bounds,
    orders: filteredOrders,
    inquiries: filteredInquiries,
    rmaClaims: filteredRmas,
  };
}

// ---------- 1. Sales & Revenue ----------

export interface RevenueTimePoint {
  key: string;
  label: string;
  orders: number;
  grossRevenuePhp: number;
  refundedPhp: number;
  netRevenuePhp: number;
  units: number;
}

export interface SalesProductRow {
  sku: string;
  name: string;
  unitsSold: number;
  orderCount: number;
  grossRevenuePhp: number;
  avgPricePhp: number;
  sharePct: number;
}

export function buildSalesRevenueReport(orders: Order[]) {
  const validOrders = orders.filter((o) => o.status !== 'Cancelled');
  const cancelledOrders = orders.filter((o) => o.status === 'Cancelled');

  const grossRevenuePhp = validOrders.reduce((s, o) => s + Number(o.totalPhp || 0), 0);
  const refundedPhp = orders.reduce((s, o) => s + Number(o.refundedPhp || 0), 0);
  const netRevenuePhp = Math.max(0, grossRevenuePhp - refundedPhp);
  const shippingRevenuePhp = validOrders.reduce((s, o) => s + Number(o.shippingFeePhp || 0), 0);
  const taxCollectedPhp = validOrders.reduce(
    (s, o) => s + (typeof o.taxPhp === 'number' ? o.taxPhp : (Number(o.totalPhp || 0) * 12) / 112),
    0
  );
  const unitsSold = validOrders.reduce(
    (s, o) => s + o.items.reduce((acc, i) => acc + Math.max(0, i.quantity || 0), 0),
    0
  );
  const avgOrderValuePhp = validOrders.length > 0 ? grossRevenuePhp / validOrders.length : 0;
  const refundRatePct = grossRevenuePhp > 0 ? Number(((refundedPhp / grossRevenuePhp) * 100).toFixed(1)) : 0;
  const cancelRatePct = orders.length > 0 ? Number(((cancelledOrders.length / orders.length) * 100).toFixed(1)) : 0;

  // Determine grouping granularity automatically based on time span
  const timestamps = validOrders
    .map((o) => new Date(o.createdAt).getTime())
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);
  const spanDays =
    timestamps.length >= 2 ? (timestamps[timestamps.length - 1] - timestamps[0]) / DAY_MS : 1;
  const granularity: 'day' | 'month' | 'quarter' =
    spanDays > 420 ? 'quarter' : spanDays > 65 ? 'month' : 'day';

  const bucketMap = new Map<string, RevenueTimePoint>();
  const toBucket = (iso: string): { key: string; label: string } | null => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    if (granularity === 'day') {
      const key = iso.slice(0, 10);
      return {
        key,
        label: d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }),
      };
    }
    if (granularity === 'month') {
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      return {
        key,
        label: d.toLocaleDateString('en-PH', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      };
    }
    const q = Math.floor(d.getUTCMonth() / 3) + 1;
    const key = `${d.getUTCFullYear()}-Q${q}`;
    return { key, label: `Q${q} ${d.getUTCFullYear()}` };
  };

  for (const o of validOrders) {
    const b = toBucket(o.createdAt);
    if (!b) continue;
    const entry = bucketMap.get(b.key) || {
      key: b.key,
      label: b.label,
      orders: 0,
      grossRevenuePhp: 0,
      refundedPhp: 0,
      netRevenuePhp: 0,
      units: 0,
    };
    const rf = Number(o.refundedPhp || 0);
    entry.orders += 1;
    entry.grossRevenuePhp += Number(o.totalPhp || 0);
    entry.refundedPhp += rf;
    entry.netRevenuePhp = Math.max(0, entry.grossRevenuePhp - entry.refundedPhp);
    entry.units += o.items.reduce((acc, i) => acc + Math.max(0, i.quantity || 0), 0);
    bucketMap.set(b.key, entry);
  }
  const timeSeries = Array.from(bucketMap.values()).sort((a, b) => a.key.localeCompare(b.key));

  // Yearly comparison (always useful for 2023-2026 history!)
  const yearMap = new Map<string, { year: string; orders: number; grossRevenuePhp: number; netRevenuePhp: number; aovPhp: number }>();
  for (const o of validOrders) {
    const yr = (o.createdAt || '').slice(0, 4);
    if (!/^\d{4}$/.test(yr)) continue;
    const row = yearMap.get(yr) || { year: yr, orders: 0, grossRevenuePhp: 0, netRevenuePhp: 0, aovPhp: 0 };
    row.orders += 1;
    row.grossRevenuePhp += Number(o.totalPhp || 0);
    row.netRevenuePhp += Math.max(0, Number(o.totalPhp || 0) - Number(o.refundedPhp || 0));
    yearMap.set(yr, row);
  }
  const byYear = Array.from(yearMap.values())
    .map((r) => ({ ...r, aovPhp: r.orders > 0 ? r.grossRevenuePhp / r.orders : 0 }))
    .sort((a, b) => b.year.localeCompare(a.year));

  // Payment methods
  const payMap = new Map<string, { method: string; orders: number; revenuePhp: number; sharePct: number }>();
  for (const o of validOrders) {
    const method = o.paymentMethod || 'Unspecified';
    const row = payMap.get(method) || { method, orders: 0, revenuePhp: 0, sharePct: 0 };
    row.orders += 1;
    row.revenuePhp += Number(o.totalPhp || 0);
    payMap.set(method, row);
  }
  const byPaymentMethod = Array.from(payMap.values())
    .map((r) => ({
      ...r,
      sharePct: grossRevenuePhp > 0 ? Number(((r.revenuePhp / grossRevenuePhp) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.revenuePhp - a.revenuePhp);

  // Payment status split
  const paymentStatusMap = new Map<string, { status: string; count: number; amountPhp: number }>();
  for (const o of orders) {
    const key =
      o.paymentStatus === 'paid'
        ? 'Paid'
        : o.paymentStatus === 'pending'
          ? 'Pending / COD'
          : o.paymentStatus === 'partially_refunded'
            ? 'Partially Refunded'
            : 'Refunded';
    const row = paymentStatusMap.get(key) || { status: key, count: 0, amountPhp: 0 };
    row.count += 1;
    row.amountPhp += Number(o.totalPhp || 0);
    paymentStatusMap.set(key, row);
  }
  const byPaymentStatus = Array.from(paymentStatusMap.values()).sort((a, b) => b.amountPhp - a.amountPhp);

  // Sales channels
  const channelMap = new Map<string, { channel: string; orders: number; revenuePhp: number; aovPhp: number; sharePct: number }>();
  for (const o of validOrders) {
    const channel = o.salesChannel || 'Online Store';
    const row = channelMap.get(channel) || { channel, orders: 0, revenuePhp: 0, aovPhp: 0, sharePct: 0 };
    row.orders += 1;
    row.revenuePhp += Number(o.totalPhp || 0);
    channelMap.set(channel, row);
  }
  const byChannel = Array.from(channelMap.values())
    .map((r) => ({
      ...r,
      aovPhp: r.orders > 0 ? r.revenuePhp / r.orders : 0,
      sharePct: grossRevenuePhp > 0 ? Number(((r.revenuePhp / grossRevenuePhp) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.revenuePhp - a.revenuePhp);

  // Regions
  const regions: DeliveryRegion[] = ['Metro Manila', 'Luzon', 'Visayas', 'Mindanao'];
  const byRegion = regions.map((region) => {
    const matching = validOrders.filter((o) => o.region === region);
    const rev = matching.reduce((s, o) => s + Number(o.totalPhp || 0), 0);
    return {
      region,
      orders: matching.length,
      revenuePhp: rev,
      aovPhp: matching.length > 0 ? rev / matching.length : 0,
      sharePct: grossRevenuePhp > 0 ? Number(((rev / grossRevenuePhp) * 100).toFixed(1)) : 0,
    };
  });

  // Top Products / SKUs
  const skuMap = new Map<string, { sku: string; name: string; unitsSold: number; orders: Set<string>; grossRevenuePhp: number }>();
  for (const o of validOrders) {
    for (const item of o.items) {
      const key = item.sku || item.name;
      const entry = skuMap.get(key) || {
        sku: item.sku || '—',
        name: item.name,
        unitsSold: 0,
        orders: new Set<string>(),
        grossRevenuePhp: 0,
      };
      const qty = Math.max(0, item.quantity || 0);
      entry.unitsSold += qty;
      entry.orders.add(o.id);
      entry.grossRevenuePhp += qty * Number(item.unitPricePhp || 0);
      skuMap.set(key, entry);
    }
  }
  const totalProductRev = Array.from(skuMap.values()).reduce((s, r) => s + r.grossRevenuePhp, 0);
  const products: SalesProductRow[] = Array.from(skuMap.values())
    .map((r) => ({
      sku: r.sku,
      name: r.name,
      unitsSold: r.unitsSold,
      orderCount: r.orders.size,
      grossRevenuePhp: r.grossRevenuePhp,
      avgPricePhp: r.unitsSold > 0 ? r.grossRevenuePhp / r.unitsSold : 0,
      sharePct: totalProductRev > 0 ? Number(((r.grossRevenuePhp / totalProductRev) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.grossRevenuePhp - a.grossRevenuePhp);

  return {
    totalOrders: orders.length,
    validOrdersCount: validOrders.length,
    cancelledOrdersCount: cancelledOrders.length,
    grossRevenuePhp,
    refundedPhp,
    netRevenuePhp,
    shippingRevenuePhp,
    taxCollectedPhp,
    unitsSold,
    avgOrderValuePhp,
    refundRatePct,
    cancelRatePct,
    granularity,
    timeSeries,
    byYear,
    byPaymentMethod,
    byPaymentStatus,
    byChannel,
    byRegion,
    products,
  };
}

// ---------- 2. Fulfillment Speed ----------

export function buildFulfillmentSpeedReport(orders: Order[], inquiries: InquiryTicket[], nowMs = Date.now()) {
  const base = calculateOrderFulfillmentAnalytics(orders, inquiries, nowMs);

  // Full unfulfilled queue (no 8-row truncation)
  const fullOpenQueue = orders
    .filter((o) => o.status !== 'Cancelled')
    .filter((o) => {
      const f = getFulfillmentStatus(o);
      return f === 'Unfulfilled' || f === 'Partially fulfilled';
    })
    .map((o) => {
      const sla = getOrderSlaInfo(o, nowMs);
      return {
        orderId: o.id,
        customerName: o.customerName,
        city: o.city,
        region: o.region,
        courier: o.courier,
        fulfillmentStatus: getFulfillmentStatus(o),
        totalPhp: o.totalPhp,
        itemCount: o.items.reduce((s, i) => s + i.quantity, 0),
        waitingHours: sla.elapsedHours,
        targetHours: sla.targetHours,
        isOverdue: sla.remainingHours < 0,
        createdAt: o.createdAt,
      };
    })
    .sort((a, b) => b.waitingHours - a.waitingHours);

  // Fulfillment status breakdown
  const statusMap = new Map<string, number>();
  for (const o of orders) {
    const f = getFulfillmentStatus(o);
    statusMap.set(f, (statusMap.get(f) || 0) + 1);
  }
  const byFulfillmentStatus = Array.from(statusMap.entries())
    .map(([status, count]) => ({
      status,
      count,
      pct: orders.length > 0 ? Math.round((count / orders.length) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  // First response time buckets
  const inquiriesByOrder = new Map<string, InquiryTicket[]>();
  for (const t of inquiries) {
    if (!t.orderId) continue;
    const key = t.orderId.toLowerCase();
    const list = inquiriesByOrder.get(key) || [];
    list.push(t);
    inquiriesByOrder.set(key, list);
  }
  const respHoursList: number[] = [];
  for (const o of orders) {
    if (o.status === 'Cancelled') continue;
    const startMs = new Date(o.createdAt).getTime();
    if (!Number.isFinite(startMs)) continue;
    const candidates: number[] = [];
    for (const n of o.notes || []) {
      const ms = new Date(n.createdAt).getTime();
      if (Number.isFinite(ms) && ms >= startMs) candidates.push(ms);
    }
    for (const ev of o.timeline || []) {
      if (ev.type === 'comment' || ev.type === 'note' || ev.type === 'fulfillment' || ev.type === 'rma') {
        const ms = new Date(ev.timestamp).getTime();
        if (Number.isFinite(ms) && ms >= startMs) candidates.push(ms);
      }
    }
    for (const t of inquiriesByOrder.get(o.id.toLowerCase()) || []) {
      for (const m of t.messages || []) {
        if (m.senderRole === 'agent' || m.senderRole === 'internal') {
          const ms = new Date(m.createdAt).getTime();
          if (Number.isFinite(ms) && ms >= startMs) candidates.push(ms);
        }
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => a - b);
      respHoursList.push(Math.max(0.05, (candidates[0] - startMs) / HOUR_MS));
    }
  }
  const respDefs = [
    { label: 'Under 15m', min: 0, max: 0.25 },
    { label: '15m – 1h', min: 0.25, max: 1 },
    { label: '1h – 4h', min: 1, max: 4 },
    { label: '4h – 12h', min: 4, max: 12 },
    { label: '12h – 24h', min: 12, max: 24 },
    { label: 'Over 24h', min: 24, max: Infinity },
  ];
  const responseBuckets = respDefs.map((b) => {
    const count = respHoursList.filter((h) => h >= b.min && h < b.max).length;
    return {
      label: b.label,
      count,
      pct: respHoursList.length > 0 ? Math.round((count / respHoursList.length) * 100) : 0,
    };
  });

  // Day-of-week intake volume
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayCounts = dayNames.map((day) => ({ day, orders: 0, revenuePhp: 0 }));
  for (const o of orders) {
    if (o.status === 'Cancelled') continue;
    const d = new Date(o.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const idx = d.getUTCDay();
    dayCounts[idx].orders += 1;
    dayCounts[idx].revenuePhp += Number(o.totalPhp || 0);
  }

  return {
    ...base,
    byFulfillmentStatus,
    responseBuckets,
    byDayOfWeek: dayCounts,
    fullOpenQueue,
  };
}

// ---------- 3. Courier & Delivery SLA ----------

export function buildDeliverySlaReport(orders: Order[], nowMs = Date.now()) {
  const activeOrders = orders.filter((o) => o.status !== 'Cancelled');
  const regionalSla = buildCourierRegionSla(orders);

  const courierMap = new Map<
    string,
    {
      courier: string;
      total: number;
      delivered: number;
      inTransit: number;
      pending: number;
      exceptions: number;
      totalDays: number;
      onTimeCount: number;
    }
  >();

  const regionTargetDays: Record<DeliveryRegion, number> = {
    'Metro Manila': 2.5,
    Luzon: 3.5,
    Visayas: 5.0,
    Mindanao: 6.0,
  };

  const exceptionCodeMap = new Map<string, number>();
  let openExceptionsCount = 0;
  let overdueCount = 0;
  let atRiskCount = 0;
  let onTimeDelivered = 0;
  let totalDelivered = 0;

  const atRiskOrExceptionShipments: Array<{
    orderId: string;
    customerName: string;
    city: string;
    region: DeliveryRegion;
    courier: string;
    trackingNumber: string;
    status: Order['status'];
    slaState: ReturnType<typeof getOrderSlaInfo>['state'];
    elapsedHours: number;
    targetHours: number;
    exceptionCode?: string;
    exceptionNote?: string;
  }> = [];

  for (const o of activeOrders) {
    const courier = o.courier || 'Unassigned';
    const entry = courierMap.get(courier) || {
      courier,
      total: 0,
      delivered: 0,
      inTransit: 0,
      pending: 0,
      exceptions: 0,
      totalDays: 0,
      onTimeCount: 0,
    };
    entry.total += 1;
    if (o.status === 'Delivered') {
      entry.delivered += 1;
      totalDelivered += 1;
      const start = new Date(o.createdAt).getTime();
      const deliveredEv = o.trackingHistory.find((e) => /delivered/i.test(e.stage));
      const end = new Date(o.deliveredAt || deliveredEv?.timestamp || o.createdAt).getTime();
      const targetDays = regionTargetDays[o.region] || 4;
      const days =
        Number.isFinite(start) && Number.isFinite(end) && end >= start
          ? Math.max(0.3, (end - start) / DAY_MS)
          : targetDays - 0.5;
      entry.totalDays += days;
      if (days <= targetDays) {
        entry.onTimeCount += 1;
        onTimeDelivered += 1;
      }
    } else if (o.status === 'Shipped') {
      entry.inTransit += 1;
    } else {
      entry.pending += 1;
    }

    const hasOpenException = Boolean(o.trackingException && !o.trackingException.resolvedAt);
    if (hasOpenException) {
      entry.exceptions += 1;
      openExceptionsCount += 1;
      const code = o.trackingException!.code;
      exceptionCodeMap.set(code, (exceptionCodeMap.get(code) || 0) + 1);
    }

    const sla = getOrderSlaInfo(o, nowMs);
    if (sla.state === 'Overdue') overdueCount += 1;
    if (sla.state === 'At Risk') atRiskCount += 1;

    if (sla.state === 'Overdue' || sla.state === 'At Risk' || sla.state === 'Exception') {
      atRiskOrExceptionShipments.push({
        orderId: o.id,
        customerName: o.customerName,
        city: o.city,
        region: o.region,
        courier,
        trackingNumber: o.trackingNumber || '—',
        status: o.status,
        slaState: sla.state,
        elapsedHours: sla.elapsedHours,
        targetHours: sla.targetHours,
        exceptionCode: hasOpenException ? o.trackingException!.code : undefined,
        exceptionNote: hasOpenException ? o.trackingException!.note : undefined,
      });
    }

    courierMap.set(courier, entry);
  }

  const byCourier = Array.from(courierMap.values())
    .map((c) => ({
      courier: c.courier,
      total: c.total,
      delivered: c.delivered,
      inTransit: c.inTransit,
      pending: c.pending,
      exceptions: c.exceptions,
      exceptionRatePct: c.total > 0 ? Number(((c.exceptions / c.total) * 100).toFixed(1)) : 0,
      avgDays: c.delivered > 0 ? Number((c.totalDays / c.delivered).toFixed(1)) : null,
      onTimePct: c.delivered > 0 ? Math.round((c.onTimeCount / c.delivered) * 100) : null,
    }))
    .sort((a, b) => b.total - a.total);

  const exceptionsByCode = Array.from(exceptionCodeMap.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count);

  const overallOnTimePct = totalDelivered > 0 ? Math.round((onTimeDelivered / totalDelivered) * 100) : 0;

  return {
    totalShipments: activeOrders.length,
    totalDelivered,
    overallOnTimePct,
    openExceptionsCount,
    overdueCount,
    atRiskCount,
    regionalSla,
    byCourier,
    exceptionsByCode,
    atRiskOrExceptionShipments: atRiskOrExceptionShipments.sort(
      (a, b) => b.elapsedHours - a.elapsedHours
    ),
  };
}

// ---------- 4. Customer Service ----------

export function buildCustomerServiceReport(inquiries: InquiryTicket[], nowMs = Date.now()) {
  const total = inquiries.length;
  const resolved = inquiries.filter((t) => t.status === 'Resolved');
  const open = inquiries.filter((t) => t.status !== 'Resolved');

  const statusMap = new Map<string, number>();
  const priorityMap = new Map<string, number>();
  const slaStateMap = new Map<string, number>([
    ['On Track', 0],
    ['At Risk', 0],
    ['Breached', 0],
    ['Resolved', 0],
  ]);

  const channelStats = new Map<string, { channel: string; total: number; resolved: number; open: number; resHours: number[] }>();
  const categoryStats = new Map<string, { category: string; total: number; resolved: number; open: number; resHours: number[] }>();
  const agentStats = new Map<string, { agent: string; total: number; open: number; resolved: number; breached: number; resHours: number[]; firstReplyHours: number[] }>();

  const agingDefs = [
    { label: 'Under 4h', min: 0, max: 4, count: 0 },
    { label: '4h – 24h', min: 4, max: 24, count: 0 },
    { label: '1d – 3d', min: 24, max: 72, count: 0 },
    { label: '3d – 7d', min: 72, max: 168, count: 0 },
    { label: 'Over 7d', min: 168, max: Infinity, count: 0 },
  ];

  const allResHours: number[] = [];
  const allFirstReplyHours: number[] = [];

  for (const t of inquiries) {
    statusMap.set(t.status, (statusMap.get(t.status) || 0) + 1);
    priorityMap.set(t.priority, (priorityMap.get(t.priority) || 0) + 1);
    const sla = calculateSlaState(t, nowMs);
    slaStateMap.set(sla.state, (slaStateMap.get(sla.state) || 0) + 1);

    const startMs = new Date(t.createdAt).getTime();
    let resHrs: number | null = null;
    if (t.status === 'Resolved' && t.resolvedAt && Number.isFinite(startMs)) {
      const endMs = new Date(t.resolvedAt).getTime();
      if (Number.isFinite(endMs) && endMs >= startMs) {
        resHrs = (endMs - startMs) / HOUR_MS;
        allResHours.push(resHrs);
      }
    }

    let firstReplyHrs: number | null = null;
    if (Number.isFinite(startMs)) {
      const agentMsgs = (t.messages || [])
        .filter((m) => m.senderRole === 'agent')
        .map((m) => new Date(m.createdAt).getTime())
        .filter((ms) => Number.isFinite(ms) && ms >= startMs)
        .sort((a, b) => a - b);
      if (agentMsgs.length > 0) {
        firstReplyHrs = Math.max(0.05, (agentMsgs[0] - startMs) / HOUR_MS);
        allFirstReplyHours.push(firstReplyHrs);
      }
    }

    if (t.status !== 'Resolved' && Number.isFinite(startMs)) {
      const ageHrs = Math.max(0, (nowMs - startMs) / HOUR_MS);
      const bucket = agingDefs.find((b) => ageHrs >= b.min && ageHrs < b.max);
      if (bucket) bucket.count += 1;
    }

    const ch = channelStats.get(t.channel) || { channel: t.channel, total: 0, resolved: 0, open: 0, resHours: [] };
    ch.total += 1;
    if (t.status === 'Resolved') ch.resolved += 1;
    else ch.open += 1;
    if (resHrs !== null) ch.resHours.push(resHrs);
    channelStats.set(t.channel, ch);

    const cat = categoryStats.get(t.category) || { category: t.category, total: 0, resolved: 0, open: 0, resHours: [] };
    cat.total += 1;
    if (t.status === 'Resolved') cat.resolved += 1;
    else cat.open += 1;
    if (resHrs !== null) cat.resHours.push(resHrs);
    categoryStats.set(t.category, cat);

    const agName = t.assignee || 'Unassigned';
    const ag = agentStats.get(agName) || { agent: agName, total: 0, open: 0, resolved: 0, breached: 0, resHours: [], firstReplyHours: [] };
    ag.total += 1;
    if (t.status === 'Resolved') ag.resolved += 1;
    else ag.open += 1;
    if (sla.state === 'Breached') ag.breached += 1;
    if (resHrs !== null) ag.resHours.push(resHrs);
    if (firstReplyHrs !== null) ag.firstReplyHours.push(firstReplyHrs);
    agentStats.set(agName, ag);
  }

  const avg = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(1)) : null;

  const breachedCount = slaStateMap.get('Breached') || 0;
  const atRiskCount = slaStateMap.get('At Risk') || 0;
  const compliancePct = total > 0 ? Math.round(((total - breachedCount) / total) * 100) : 100;

  return {
    total,
    openCount: open.length,
    resolvedCount: resolved.length,
    breachedCount,
    atRiskCount,
    compliancePct,
    avgResolutionHours: avg(allResHours),
    avgFirstReplyHours: avg(allFirstReplyHours),
    byStatus: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
    byPriority: ['Urgent', 'High', 'Normal', 'Low'].map((priority) => ({
      priority,
      count: priorityMap.get(priority) || 0,
    })),
    bySlaState: Array.from(slaStateMap.entries()).map(([state, count]) => ({ state, count })),
    backlogAging: agingDefs.map((b) => ({
      label: b.label,
      count: b.count,
      pct: open.length > 0 ? Math.round((b.count / open.length) * 100) : 0,
    })),
    byChannel: Array.from(channelStats.values())
      .map((c) => ({
        channel: c.channel,
        total: c.total,
        open: c.open,
        resolved: c.resolved,
        avgResolutionHours: avg(c.resHours),
      }))
      .sort((a, b) => b.total - a.total),
    byCategory: Array.from(categoryStats.values())
      .map((c) => ({
        category: c.category,
        total: c.total,
        open: c.open,
        resolved: c.resolved,
        avgResolutionHours: avg(c.resHours),
      }))
      .sort((a, b) => b.total - a.total),
    byAgent: Array.from(agentStats.values())
      .map((a) => ({
        agent: a.agent,
        total: a.total,
        open: a.open,
        resolved: a.resolved,
        breached: a.breached,
        closeRatePct: a.total > 0 ? Math.round((a.resolved / a.total) * 100) : 0,
        avgFirstReplyHours: avg(a.firstReplyHours),
        avgResolutionHours: avg(a.resHours),
      }))
      .sort((a, b) => b.total - a.total),
  };
}

// ---------- 5. Inventory & Reorder ----------

export function buildInventoryForecastReport(inventory: InventoryItem[], orders: Order[]) {
  const categoryStats = buildInventoryCategoryStats(inventory);
  const priceBySku = new Map(inventory.map((i) => [i.sku, i.unitPricePhp]));

  const totalUnitsOnHand = inventory.reduce((s, i) => s + i.onHand, 0);
  const totalReserved = inventory.reduce((s, i) => s + i.reserved, 0);
  const totalAvailable = inventory.reduce((s, i) => s + getAvailableStock(i), 0);
  const totalStockValuePhp = inventory.reduce((s, i) => s + i.onHand * i.unitPricePhp, 0);
  const lowStockCount = inventory.filter((i) => getStockHealth(i) === 'Low Stock').length;
  const outOfStockCount = inventory.filter((i) => getStockHealth(i) === 'Out of Stock').length;
  const healthyCount = inventory.filter((i) => getStockHealth(i) === 'In Stock').length;

  const hubMap = new Map<
    WarehouseHub,
    { warehouse: WarehouseHub; skus: number; onHand: number; reserved: number; available: number; valuePhp: number; lowOrOut: number }
  >();
  for (const item of inventory) {
    const entry = hubMap.get(item.warehouse) || {
      warehouse: item.warehouse,
      skus: 0,
      onHand: 0,
      reserved: 0,
      available: 0,
      valuePhp: 0,
      lowOrOut: 0,
    };
    entry.skus += 1;
    entry.onHand += item.onHand;
    entry.reserved += item.reserved;
    entry.available += getAvailableStock(item);
    entry.valuePhp += item.onHand * item.unitPricePhp;
    if (getStockHealth(item) !== 'In Stock') entry.lowOrOut += 1;
    hubMap.set(item.warehouse, entry);
  }
  const byHub = Array.from(hubMap.values()).sort((a, b) => b.valuePhp - a.valuePhp);

  const byCategory = categoryStats.map((c) => {
    const valuePhp = inventory
      .filter((i) => i.category === c.category)
      .reduce((s, i) => s + i.onHand * i.unitPricePhp, 0);
    return { ...c, valuePhp };
  });

  const forecast = buildSkuReorderForecast(inventory, orders).map((row) => ({
    ...row,
    unitPricePhp: priceBySku.get(row.sku) || 0,
    reorderValuePhp: (priceBySku.get(row.sku) || 0) * row.recommendedReorderQty,
  }));

  const immediateCount = forecast.filter((f) => f.urgency === 'Immediate').length;
  const soonCount = forecast.filter((f) => f.urgency === 'Soon').length;
  const totalReorderValuePhp = forecast.reduce((s, f) => s + f.reorderValuePhp, 0);

  return {
    totalSkus: inventory.length,
    totalUnitsOnHand,
    totalReserved,
    totalAvailable,
    totalStockValuePhp,
    lowStockCount,
    outOfStockCount,
    healthyCount,
    immediateCount,
    soonCount,
    totalReorderValuePhp,
    byCategory,
    byHub,
    forecast,
  };
}

// ---------- 6. Returns, Refunds & RMA ----------

export function buildReturnsRmaReport(rmaClaims: RmaClaim[], orders: Order[]) {
  const totalClaims = rmaClaims.length;
  const completedClaims = rmaClaims.filter((r) => r.status === 'Completed').length;
  const deniedClaims = rmaClaims.filter((r) => r.status === 'Denied').length;
  const approvedOrBeyond = rmaClaims.filter((r) =>
    ['Approved', 'Replacement Dispatched', 'Completed'].includes(r.status)
  ).length;
  const openClaims = rmaClaims.filter((r) => r.status !== 'Completed' && r.status !== 'Denied').length;
  const approvalRatePct = totalClaims > 0 ? Math.round((approvedOrBeyond / totalClaims) * 100) : 0;
  const returnRatePct =
    orders.length > 0 ? Number(((totalClaims / orders.length) * 100).toFixed(1)) : 0;
  const replacementsCreated = rmaClaims.filter((r) => Boolean(r.replacementOrderId)).length;

  const statusOrder = [
    'Requested',
    'Inspection',
    'Approved',
    'Replacement Dispatched',
    'Completed',
    'Denied',
  ];
  const byStatus = statusOrder.map((status) => ({
    status,
    count: rmaClaims.filter((r) => r.status === status).length,
  }));

  const typeMap = new Map<string, number>();
  const skuMap = new Map<string, { sku: string; productName: string; count: number; warrantyCount: number; defectCount: number }>();
  const agentMap = new Map<string, { agent: string; total: number; open: number; completed: number }>();

  for (const r of rmaClaims) {
    typeMap.set(r.type, (typeMap.get(r.type) || 0) + 1);

    const skuEntry = skuMap.get(r.sku) || {
      sku: r.sku,
      productName: r.productName,
      count: 0,
      warrantyCount: 0,
      defectCount: 0,
    };
    skuEntry.count += 1;
    if (r.type === '10-Year Warranty') skuEntry.warrantyCount += 1;
    if (r.type === 'Transit Defect') skuEntry.defectCount += 1;
    skuMap.set(r.sku, skuEntry);

    const ag = agentMap.get(r.assignee || 'Unassigned') || {
      agent: r.assignee || 'Unassigned',
      total: 0,
      open: 0,
      completed: 0,
    };
    ag.total += 1;
    if (r.status === 'Completed' || r.status === 'Denied') ag.completed += 1;
    else ag.open += 1;
    agentMap.set(ag.agent, ag);
  }

  // Refund reasons & totals from orders
  const refundReasonsMap = new Map<string, { reason: string; count: number; amountPhp: number }>();
  let totalRefundedPhp = 0;
  let refundEventsCount = 0;
  for (const o of orders) {
    totalRefundedPhp += Number(o.refundedPhp || 0);
    for (const rf of o.refunds || []) {
      refundEventsCount += 1;
      const reason = rf.reason || 'Unspecified';
      const row = refundReasonsMap.get(reason) || { reason, count: 0, amountPhp: 0 };
      row.count += 1;
      row.amountPhp += Number(rf.amountPhp || 0);
      refundReasonsMap.set(reason, row);
    }
  }

  return {
    totalClaims,
    openClaims,
    completedClaims,
    deniedClaims,
    approvalRatePct,
    returnRatePct,
    replacementsCreated,
    totalRefundedPhp,
    refundEventsCount,
    byStatus,
    byType: Array.from(typeMap.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count),
    topReturnedSkus: Array.from(skuMap.values()).sort((a, b) => b.count - a.count),
    refundReasons: Array.from(refundReasonsMap.values()).sort((a, b) => b.amountPhp - a.amountPhp),
    byAgent: Array.from(agentMap.values()).sort((a, b) => b.total - a.total),
  };
}

// ---------- 7. Customer Insights ----------

export function buildCustomerInsightsReport(
  orders: Order[],
  inquiries: InquiryTicket[],
  rmaClaims: RmaClaim[]
) {
  const byEmail = new Map<
    string,
    {
      email: string;
      name: string;
      city: string;
      region: DeliveryRegion;
      orders: number;
      netSpendPhp: number;
      tickets: number;
      rmas: number;
      lastOrderDate: string;
      isVip: boolean;
    }
  >();

  const ensure = (email: string, name: string, city = '—', region: DeliveryRegion = 'Metro Manila') => {
    const key = email.trim().toLowerCase() || name.trim().toLowerCase();
    let rec = byEmail.get(key);
    if (!rec) {
      rec = {
        email: email.trim(),
        name: name.trim(),
        city,
        region,
        orders: 0,
        netSpendPhp: 0,
        tickets: 0,
        rmas: 0,
        lastOrderDate: '',
        isVip: false,
      };
      byEmail.set(key, rec);
    }
    return rec;
  };

  for (const o of orders) {
    if (o.status === 'Cancelled') continue;
    const rec = ensure(o.customerEmail, o.customerName, o.city, o.region);
    rec.orders += 1;
    rec.netSpendPhp += Math.max(0, Number(o.totalPhp || 0) - Number(o.refundedPhp || 0));
    if (!rec.lastOrderDate || o.createdAt > rec.lastOrderDate) {
      rec.lastOrderDate = o.createdAt;
    }
    if (o.tags.includes('VIP')) rec.isVip = true;
  }
  for (const t of inquiries) {
    const rec = ensure(t.customerEmail, t.customerName);
    rec.tickets += 1;
  }
  for (const r of rmaClaims) {
    const rec = ensure(r.customerEmail, r.customerName);
    rec.rmas += 1;
  }

  const customers = Array.from(byEmail.values())
    .map((c) => ({
      ...c,
      isVip: c.isVip || c.netSpendPhp >= 30000,
      repeatIssue: c.tickets >= 2 || c.rmas >= 1,
    }))
    .sort((a, b) => b.netSpendPhp - a.netSpendPhp);

  const buyers = customers.filter((c) => c.orders > 0);
  const repeatBuyers = buyers.filter((c) => c.orders >= 2);
  const singleBuyers = buyers.filter((c) => c.orders === 1);
  const repeatRatePct = buyers.length > 0 ? Math.round((repeatBuyers.length / buyers.length) * 100) : 0;
  const repeatRevenuePhp = repeatBuyers.reduce((s, c) => s + c.netSpendPhp, 0);
  const singleRevenuePhp = singleBuyers.reduce((s, c) => s + c.netSpendPhp, 0);
  const totalRevenuePhp = repeatRevenuePhp + singleRevenuePhp;
  const avgLtvPhp = buyers.length > 0 ? totalRevenuePhp / buyers.length : 0;
  const avgOrdersPerCustomer =
    buyers.length > 0
      ? Number((buyers.reduce((s, c) => s + c.orders, 0) / buyers.length).toFixed(2))
      : 0;
  const vipCount = buyers.filter((c) => c.isVip).length;
  const repeatIssueCount = customers.filter((c) => c.repeatIssue).length;

  const ltvTiers = [
    { tier: 'Under ₱5k', min: 0, max: 5000 },
    { tier: '₱5k – ₱15k', min: 5000, max: 15000 },
    { tier: '₱15k – ₱30k', min: 15000, max: 30000 },
    { tier: '₱30k – ₱60k', min: 30000, max: 60000 },
    { tier: '₱60k+', min: 60000, max: Infinity },
  ].map((t) => {
    const match = buyers.filter((b) => b.netSpendPhp >= t.min && b.netSpendPhp < t.max);
    return {
      tier: t.tier,
      customers: match.length,
      revenuePhp: match.reduce((s, b) => s + b.netSpendPhp, 0),
    };
  });

  const regions: DeliveryRegion[] = ['Metro Manila', 'Luzon', 'Visayas', 'Mindanao'];
  const byRegion = regions.map((region) => {
    const match = buyers.filter((b) => b.region === region);
    const rev = match.reduce((s, b) => s + b.netSpendPhp, 0);
    return {
      region,
      customers: match.length,
      repeatCustomers: match.filter((b) => b.orders >= 2).length,
      revenuePhp: rev,
      avgLtvPhp: match.length > 0 ? rev / match.length : 0,
    };
  });

  return {
    totalBuyers: buyers.length,
    repeatBuyersCount: repeatBuyers.length,
    singleBuyersCount: singleBuyers.length,
    repeatRatePct,
    repeatRevenuePhp,
    singleRevenuePhp,
    repeatRevenueSharePct:
      totalRevenuePhp > 0 ? Math.round((repeatRevenuePhp / totalRevenuePhp) * 100) : 0,
    avgLtvPhp,
    avgOrdersPerCustomer,
    vipCount,
    repeatIssueCount,
    ltvTiers,
    byRegion,
    customers,
  };
}
