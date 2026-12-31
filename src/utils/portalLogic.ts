import {
  AuditLine,
  CustomerNote,
  CustomerProfile,
  DeliveryRegion,
  FulfillmentStatus,
  InquiryPriority,
  InquiryStatus,
  InquiryTicket,
  InventoryItem,
  Order,
  OrderRefund,
  OrderStatus,
  OrderTimelineEvent,
  RmaClaim,
  SlaState,
  StockHealth,
  StockTransfer,
} from '../types/portal';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function formatPhp(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getStockHealth(item: Pick<InventoryItem, 'onHand' | 'reorderPoint'>): StockHealth {
  if (item.onHand <= 0) return 'Out of Stock';
  if (item.onHand <= item.reorderPoint) return 'Low Stock';
  return 'In Stock';
}

export function getAvailableStock(item: Pick<InventoryItem, 'onHand' | 'reserved'>): number {
  return Math.max(0, item.onHand - item.reserved);
}

export function applyStockAdjustment(
  items: InventoryItem[],
  sku: string,
  delta: number,
  timestampIso: string
): { updatedItems: InventoryItem[]; previousQty: number; newQty: number } | null {
  const index = items.findIndex((i) => i.sku === sku);
  if (index === -1) return null;

  const target = items[index];
  const previousQty = target.onHand;
  const newQty = Math.max(0, previousQty + delta);

  const updatedItems = items.map((item) =>
    item.sku === sku
      ? {
          ...item,
          onHand: newQty,
          lastRestocked: delta > 0 ? timestampIso : item.lastRestocked,
        }
      : item
  );

  return { updatedItems, previousQty, newQty };
}

export function calculateRefundSummary(order: Pick<Order, 'totalPhp' | 'refundedPhp'>) {
  const refundedPhp = Math.max(0, Math.min(order.totalPhp, Number(order.refundedPhp || 0)));
  const remainingPhp = Math.max(0, Math.round((order.totalPhp - refundedPhp) * 100) / 100);
  const isFullyRefunded = remainingPhp <= 0.01 && refundedPhp > 0;
  return { refundedPhp, remainingPhp, isFullyRefunded };
}

export function applyOrderRefund(
  order: Order,
  amountPhp: number,
  reason: string,
  restock: boolean,
  actor: string,
  source: 'shopify' | 'workspace',
  timestampIso: string
): Order {
  const { refundedPhp, remainingPhp } = calculateRefundSummary(order);
  const safeAmount = Math.round(Math.max(0, Math.min(amountPhp, remainingPhp)) * 100) / 100;
  if (safeAmount <= 0) return order;

  const newRefund: OrderRefund = {
    id: `rf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    amountPhp: safeAmount,
    reason: reason.trim() || 'Customer refund',
    restock,
    actor,
    source,
    createdAt: timestampIso,
  };

  const nextRefunded = Math.round((refundedPhp + safeAmount) * 100) / 100;
  const paymentStatus: Order['paymentStatus'] =
    nextRefunded >= order.totalPhp - 0.01 ? 'refunded' : 'partially_refunded';

  return {
    ...order,
    refundedPhp: nextRefunded,
    paymentStatus,
    refunds: [newRefund, ...(order.refunds || [])],
    tags: paymentStatus === 'refunded' && !order.tags.includes('Refunded')
      ? [...order.tags, 'Refunded']
      : order.tags,
    notes: [
      {
        id: `n-rf-${Date.now()}`,
        author: actor,
        body: `Processed ${paymentStatus === 'refunded' ? 'full' : 'partial'} refund of ${formatPhp(safeAmount)} (${reason.trim() || 'Customer refund'}).`,
        createdAt: timestampIso,
      },
      ...order.notes,
    ],
  };
}

export function calculateSlaState(
  ticket: Pick<InquiryTicket, 'createdAt' | 'slaTargetHours' | 'status'>,
  nowMs: number
): {
  state: SlaState;
  remainingHours: number;
  elapsedHours: number;
  label: string;
} {
  if (ticket.status === 'Resolved') {
    return { state: 'Resolved', remainingHours: 0, elapsedHours: 0, label: 'Closed' };
  }
  const createdMs = new Date(ticket.createdAt).getTime();
  if (Number.isNaN(createdMs)) {
    return { state: 'On Track', remainingHours: ticket.slaTargetHours, elapsedHours: 0, label: `${ticket.slaTargetHours}h left` };
  }
  const elapsedHours = Math.max(0, (nowMs - createdMs) / HOUR_MS);
  const remainingHours = ticket.slaTargetHours - elapsedHours;

  if (remainingHours <= 0) {
    const overdueHrs = Math.abs(remainingHours);
    const label = overdueHrs >= 24 ? `${Math.round(overdueHrs / 24)}d overdue` : `${overdueHrs.toFixed(1)}h overdue`;
    return { state: 'Breached', remainingHours, elapsedHours, label };
  }

  const ratioRemaining = remainingHours / Math.max(1, ticket.slaTargetHours);
  if (ratioRemaining <= 0.25 || remainingHours <= 2) {
    return { state: 'At Risk', remainingHours, elapsedHours, label: `${remainingHours.toFixed(1)}h left` };
  }

  return { state: 'On Track', remainingHours, elapsedHours, label: `${remainingHours.toFixed(1)}h left` };
}

export function autoEscalateOverdueTickets(
  inquiries: InquiryTicket[],
  nowIso: string,
  actor = 'SLA Watchdog'
): { updatedInquiries: InquiryTicket[]; escalatedCount: number } {
  const nowMs = new Date(nowIso).getTime();
  let escalatedCount = 0;

  const updatedInquiries = inquiries.map((ticket) => {
    if (ticket.status === 'Resolved' || ticket.status === 'Waiting Customer') {
      return ticket;
    }
    const sla = calculateSlaState(ticket, nowMs);
    if (sla.state !== 'Breached') return ticket;
    if (ticket.priority === 'Urgent' && ticket.escalatedAt) return ticket;

    escalatedCount += 1;
    return {
      ...ticket,
      priority: 'Urgent' as InquiryPriority,
      escalatedAt: nowIso,
      updatedAt: nowIso,
      messages: [
        ...ticket.messages,
        {
          id: `m-esc-${Date.now()}-${escalatedCount}`,
          senderName: actor,
          senderRole: 'internal' as const,
          body: `Auto-escalated to Urgent: SLA target (${ticket.slaTargetHours}h) breached (${sla.label}). Prioritized for immediate CS follow-up.`,
          createdAt: nowIso,
        },
      ],
    };
  });

  return { updatedInquiries, escalatedCount };
}

export function getFulfillmentStatus(
  order: Pick<Order, 'fulfillmentStatus' | 'status' | 'paymentStatus'>
): FulfillmentStatus {
  if (order.fulfillmentStatus) return order.fulfillmentStatus;
  if (order.status === 'Shipped' || order.status === 'Delivered') return 'Fulfilled';
  if (order.status === 'Returned') return 'Restocked';
  if (order.status === 'Cancelled' && order.paymentStatus === 'refunded') return 'Restocked';
  return 'Unfulfilled';
}

export function calculateOrderBreakdown(order: Order) {
  const itemCount = order.items.reduce((sum, i) => sum + Math.max(0, i.quantity || 0), 0);
  const linesSubtotal = order.items.reduce(
    (sum, i) => sum + Number(i.unitPricePhp || 0) * Math.max(0, i.quantity || 0),
    0
  );
  const subtotalPhp =
    typeof order.subtotalPhp === 'number' && Number.isFinite(order.subtotalPhp)
      ? order.subtotalPhp
      : Math.round(linesSubtotal * 100) / 100;
  const inferredShipping = Math.max(0, Math.round((order.totalPhp - subtotalPhp) * 100) / 100);
  const shippingFeePhp =
    typeof order.shippingFeePhp === 'number' && Number.isFinite(order.shippingFeePhp)
      ? order.shippingFeePhp
      : inferredShipping;
  const taxesIncluded = order.taxesIncluded !== undefined ? order.taxesIncluded : true;
  const taxPhp =
    typeof order.taxPhp === 'number' && Number.isFinite(order.taxPhp)
      ? order.taxPhp
      : Math.round(((order.totalPhp * 12) / 112) * 100) / 100;
  const { refundedPhp, remainingPhp, isFullyRefunded } = calculateRefundSummary(order);
  const paidPhp =
    order.paymentStatus === 'pending'
      ? 0
      : Math.max(0, Math.round((order.totalPhp - refundedPhp) * 100) / 100);
  return {
    itemCount,
    subtotalPhp,
    shippingFeePhp,
    taxPhp,
    taxesIncluded,
    totalPhp: order.totalPhp,
    paidPhp,
    refundedPhp,
    remainingPhp,
    isFullyRefunded,
  };
}

export function buildOrderTimeline(
  order: Order,
  liveEvents: OrderTimelineEvent[] = []
): OrderTimelineEvent[] {
  const items: OrderTimelineEvent[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (ev: OrderTimelineEvent) => {
    if (!ev.id || seenIds.has(ev.id)) return;
    seenIds.add(ev.id);
    items.push(ev);
  };

  for (const ev of liveEvents) pushUnique(ev);
  for (const ev of order.timeline || []) pushUnique(ev);

  // Merge tracking history events that aren't already represented in timeline
  for (const tr of order.trackingHistory || []) {
    pushUnique({
      id: `trk-${tr.id}`,
      type: /cancel/i.test(tr.stage)
        ? 'cancel'
        : /fulfill|ship|transit|deliver/i.test(tr.stage)
          ? 'fulfillment'
          : 'system',
      message: tr.stage,
      detail: [tr.detail, tr.location].filter(Boolean).join(' · '),
      author: tr.location || 'Logistics',
      timestamp: tr.timestamp,
      source: order.source,
    });
  }

  // Merge refunds if not already present
  for (const rf of order.refunds || []) {
    pushUnique({
      id: `ref-${rf.id}`,
      type: 'refund',
      message: `A ${formatPhp(rf.amountPhp)} PHP refund was processed by ${rf.actor}.`,
      detail: `${rf.reason}${rf.restock ? ' · Items restocked' : ''}`,
      author: rf.actor,
      timestamp: rf.createdAt,
      source: rf.source,
    });
  }

  // Merge internal notes not already captured as timeline note events
  for (const n of order.notes || []) {
    const alreadyExists = items.some(
      (existing) =>
        (existing.type === 'note' || existing.type === 'comment') &&
        existing.detail === n.body
    );
    if (!alreadyExists) {
      pushUnique({
        id: `note-${n.id}`,
        type: 'note',
        message: `Note added by ${n.author}.`,
        detail: n.body,
        author: n.author,
        timestamp: n.createdAt,
        source: order.source,
      });
    }
  }

  const hasPlacement = items.some((e) => /placed this order|order created/i.test(e.message));
  if (!hasPlacement) {
    pushUnique({
      id: `syn-placed-${order.id}`,
      type: 'system',
      message: `${order.customerName} placed this order on ${order.salesChannel || 'Online Store'}${
        order.checkoutId ? ` (checkout #${order.checkoutId})` : ''
      }.`,
      author: order.customerName,
      timestamp: order.createdAt,
      source: order.source,
    });
  }

  if (order.confirmationNumber && !items.some((e) => e.message.includes(order.confirmationNumber!))) {
    pushUnique({
      id: `syn-conf-${order.id}`,
      type: 'system',
      message: `Confirmation #${order.confirmationNumber} was generated for this order.`,
      author: 'Shopify',
      timestamp: order.createdAt,
      source: order.source,
    });
  }

  if (
    order.paymentStatus !== 'pending' &&
    !items.some((e) => e.type === 'payment')
  ) {
    pushUnique({
      id: `syn-pay-${order.id}`,
      type: 'payment',
      message: `A ₱${order.totalPhp.toLocaleString('en-PH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} PHP payment was processed via ${order.paymentMethod}.`,
      author: 'Payments',
      timestamp: order.createdAt,
      source: order.source,
    });
  }

  return items.sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });
}

export function groupTimelineByDate(
  events: OrderTimelineEvent[],
  nowMs: number = Date.now()
): Array<{ label: string; events: OrderTimelineEvent[] }> {
  const nowDate = new Date(nowMs);
  const todayKey = nowDate.toISOString().slice(0, 10);
  const yestDate = new Date(nowMs - DAY_MS);
  const yestKey = yestDate.toISOString().slice(0, 10);

  const groups: Array<{ key: string; label: string; events: OrderTimelineEvent[] }> = [];
  const byKey = new Map<string, { key: string; label: string; events: OrderTimelineEvent[] }>();

  for (const ev of events) {
    const d = new Date(ev.timestamp);
    const valid = !Number.isNaN(d.getTime());
    const key = valid ? d.toISOString().slice(0, 10) : 'unknown';
    const label = !valid
      ? 'Earlier'
      : key === todayKey
        ? 'Today'
        : key === yestKey
          ? 'Yesterday'
          : d.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
    let grp = byKey.get(key);
    if (!grp) {
      grp = { key, label, events: [] };
      byKey.set(key, grp);
      groups.push(grp);
    }
    grp.events.push(ev);
  }

  return groups.map(({ label, events: groupEvents }) => ({ label, events: groupEvents }));
}

export function filterOrders(
  orders: Order[],
  query: string,
  status: OrderStatus | 'All',
  region: DeliveryRegion | 'All' = 'All',
  fulfillment: FulfillmentStatus | 'All' = 'All'
): Order[] {
  const q = query.trim().toLowerCase();
  return orders.filter((order) => {
    if (status !== 'All' && order.status !== status) return false;
    if (region !== 'All' && order.region !== region) return false;
    if (fulfillment !== 'All' && getFulfillmentStatus(order) !== fulfillment) return false;
    if (!q) return true;
    const matchesOrder =
      order.id.toLowerCase().includes(q) ||
      order.shopifyOrderId.toLowerCase().includes(q) ||
      order.customerName.toLowerCase().includes(q) ||
      order.customerEmail.toLowerCase().includes(q) ||
      order.trackingNumber.toLowerCase().includes(q) ||
      order.city.toLowerCase().includes(q) ||
      order.courier.toLowerCase().includes(q) ||
      order.items.some((item) => item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q));
    return matchesOrder;
  });
}

export function filterInquiries(
  inquiries: InquiryTicket[],
  query: string,
  status: InquiryStatus | 'All',
  priority: InquiryPriority | 'All' = 'All',
  assignee = 'All'
): InquiryTicket[] {
  const q = query.trim().toLowerCase();
  return inquiries.filter((ticket) => {
    if (status !== 'All' && ticket.status !== status) return false;
    if (priority !== 'All' && ticket.priority !== priority) return false;
    if (assignee !== 'All' && ticket.assignee !== assignee) return false;
    if (!q) return true;
    return (
      ticket.id.toLowerCase().includes(q) ||
      (ticket.orderId || '').toLowerCase().includes(q) ||
      ticket.customerName.toLowerCase().includes(q) ||
      ticket.subject.toLowerCase().includes(q) ||
      ticket.category.toLowerCase().includes(q)
    );
  });
}

export function calculateAverageResolutionHours(inquiries: InquiryTicket[]): number {
  const resolved = inquiries.filter((t) => t.status === 'Resolved' && t.resolvedAt);
  if (resolved.length === 0) return 0;

  const totalHours = resolved.reduce((acc, ticket) => {
    const start = new Date(ticket.createdAt).getTime();
    const end = new Date(ticket.resolvedAt as string).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return acc;
    return acc + (end - start) / HOUR_MS;
  }, 0);

  return Number((totalHours / resolved.length).toFixed(1));
}

export function calculateDashboardKpis(
  orders: Order[],
  inquiries: InquiryTicket[],
  inventory: InventoryItem[]
) {
  const openOrders = orders.filter((o) => o.status === 'Pending' || o.status === 'Processing').length;
  const inTransitOrders = orders.filter((o) => o.status === 'Shipped').length;
  const deliveredOrders = orders.filter((o) => o.status === 'Delivered').length;
  const grossRevenuePhp = orders
    .filter((o) => o.status !== 'Cancelled')
    .reduce((sum, o) => sum + o.totalPhp, 0);
  const openInquiries = inquiries.filter((t) => t.status !== 'Resolved').length;
  const urgentInquiries = inquiries.filter((t) => t.status !== 'Resolved' && (t.priority === 'Urgent' || t.priority === 'High')).length;
  const lowStockSkus = inventory.filter((i) => getStockHealth(i) !== 'In Stock').length;
  const outOfStockSkus = inventory.filter((i) => getStockHealth(i) === 'Out of Stock').length;
  const totalUnitsOnHand = inventory.reduce((sum, i) => sum + i.onHand, 0);
  const avgResolutionHours = calculateAverageResolutionHours(inquiries);

  const completedOrCancelled = orders.filter((o) => o.status === 'Delivered' || o.status === 'Cancelled').length;
  const fulfillmentRate =
    completedOrCancelled > 0
      ? Math.round((deliveredOrders / completedOrCancelled) * 100)
      : 100;

  return {
    openOrders,
    inTransitOrders,
    deliveredOrders,
    grossRevenuePhp,
    openInquiries,
    urgentInquiries,
    lowStockSkus,
    outOfStockSkus,
    totalUnitsOnHand,
    avgResolutionHours,
    fulfillmentRate,
  };
}

export function buildCustomerDirectory(
  orders: Order[],
  inquiries: InquiryTicket[],
  rmaClaims: RmaClaim[],
  customerNotes: CustomerNote[]
): CustomerProfile[] {
  const map = new Map<string, CustomerProfile>();

  const ensureProfile = (email: string, name: string, phone = '', city = 'Metro Manila', region: DeliveryRegion = 'Metro Manila') => {
    const key = email.trim().toLowerCase() || name.trim().toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        email: email.trim(),
        name: name.trim(),
        phone,
        city,
        region,
        lifetimeValuePhp: 0,
        orderCount: 0,
        openTicketCount: 0,
        totalTicketCount: 0,
        rmaCount: 0,
        repeatIssueFlag: false,
        isVip: false,
        lastOrderDate: '',
        orders: [],
        tickets: [],
        rmas: [],
        notes: [],
      });
    }
    return map.get(key)!;
  };

  for (const order of orders) {
    const profile = ensureProfile(order.customerEmail, order.customerName, order.customerPhone, order.city, order.region);
    profile.orders.push(order);
    profile.orderCount += 1;
    if (order.status !== 'Cancelled') {
      profile.lifetimeValuePhp += Math.max(0, order.totalPhp - Number(order.refundedPhp || 0));
    }
    if (!profile.lastOrderDate || order.createdAt > profile.lastOrderDate) {
      profile.lastOrderDate = order.createdAt;
    }
    if (!profile.phone && order.customerPhone) profile.phone = order.customerPhone;
  }

  for (const ticket of inquiries) {
    const profile = ensureProfile(ticket.customerEmail, ticket.customerName);
    profile.tickets.push(ticket);
    profile.totalTicketCount += 1;
    if (ticket.status !== 'Resolved') profile.openTicketCount += 1;
  }

  for (const rma of rmaClaims) {
    const profile = ensureProfile(rma.customerEmail, rma.customerName);
    profile.rmas.push(rma);
    profile.rmaCount += 1;
  }

  for (const note of customerNotes) {
    const key = note.customerEmail.trim().toLowerCase();
    const profile = map.get(key);
    if (profile) profile.notes.push(note);
  }

  return Array.from(map.values())
    .map((p) => ({
      ...p,
      orders: [...p.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      tickets: [...p.tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      rmas: [...p.rmas].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      notes: [...p.notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      repeatIssueFlag: p.totalTicketCount >= 2 || p.rmaCount >= 1,
      isVip: p.lifetimeValuePhp >= 30000 || p.orders.some((o) => o.tags.includes('VIP')),
    }))
    .sort((a, b) => b.lifetimeValuePhp - a.lifetimeValuePhp);
}

export function applyHubTransfer(
  inventory: InventoryItem[],
  transfer: Pick<StockTransfer, 'sku' | 'quantity' | 'toHub'>,
  timestampIso: string
): { updatedItems: InventoryItem[]; previousQty: number; newQty: number } | null {
  const index = inventory.findIndex((i) => i.sku === transfer.sku);
  if (index === -1) return null;
  const target = inventory[index];
  const previousQty = target.onHand;
  // Transfer completes into destination hub custody (updates hub assignment if full stock moved or logs custody transfer)
  const updatedItems = inventory.map((item) =>
    item.sku === transfer.sku
      ? {
          ...item,
          warehouse: transfer.quantity >= item.onHand ? transfer.toHub : item.warehouse,
          lastRestocked: timestampIso,
        }
      : item
  );
  return { updatedItems, previousQty, newQty: target.onHand };
}

export function computeAuditVariances(
  inventory: InventoryItem[],
  countedMap: Record<string, number>,
  reasonMap: Record<string, AuditLine['reasonCode']> = {}
): { lines: AuditLine[]; totalVarianceUnits: number; totalVarianceValuePhp: number } {
  const lines: AuditLine[] = inventory.map((item) => {
    const rawCounted = countedMap[item.sku];
    const countedQty = Number.isFinite(rawCounted) ? Math.max(0, Math.round(rawCounted)) : item.onHand;
    const varianceUnits = countedQty - item.onHand;
    const varianceValuePhp = varianceUnits * item.unitPricePhp;
    const defaultReason: AuditLine['reasonCode'] =
      varianceUnits === 0 ? 'Match' : varianceUnits < 0 ? 'Shrinkage / Loss' : 'Unlogged Restock';
    const reasonCode = reasonMap[item.sku] || defaultReason;
    return {
      sku: item.sku,
      productName: `${item.name} (${item.sizeVariant})`,
      systemQty: item.onHand,
      countedQty,
      varianceUnits,
      unitPricePhp: item.unitPricePhp,
      varianceValuePhp,
      reasonCode: varianceUnits === 0 ? 'Match' : reasonCode === 'Match' ? defaultReason : reasonCode,
    };
  });

  return {
    lines,
    totalVarianceUnits: lines.reduce((sum, l) => sum + l.varianceUnits, 0),
    totalVarianceValuePhp: lines.reduce((sum, l) => sum + l.varianceValuePhp, 0),
  };
}

export function applyAuditCommit(
  inventory: InventoryItem[],
  lines: AuditLine[],
  timestampIso: string
): InventoryItem[] {
  const lineMap = new Map(lines.map((l) => [l.sku, l]));
  return inventory.map((item) => {
    const line = lineMap.get(item.sku);
    if (!line || line.varianceUnits === 0) return item;
    return {
      ...item,
      onHand: Math.max(0, line.countedQty),
      lastRestocked: line.varianceUnits > 0 ? timestampIso : item.lastRestocked,
    };
  });
}

export interface DailyOrderPoint {
  dateLabel: string;
  isoDate: string;
  orders: number;
  revenuePhp: number;
}

export function buildDailyOrderSeries(
  orders: Order[],
  rangeDays: 7 | 30 | 90,
  referenceDateIso = '2026-12-28T23:59:59Z'
): DailyOrderPoint[] {
  const refTime = new Date(referenceDateIso).getTime();
  const buckets = new Map<string, { orders: number; revenuePhp: number; label: string }>();

  const daysToShow = rangeDays === 7 ? 7 : rangeDays === 30 ? 14 : 12;
  const stepDays = rangeDays === 7 ? 1 : rangeDays === 30 ? 2 : 7;

  for (let i = daysToShow - 1; i >= 0; i -= 1) {
    const start = new Date(refTime - i * stepDays * DAY_MS);
    const key = start.toISOString().slice(0, 10);
    const label = start.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
    buckets.set(key, { orders: 0, revenuePhp: 0, label });
  }

  const keys = Array.from(buckets.keys()).sort();

  for (const order of orders) {
    if (order.status === 'Cancelled') continue;
    const orderTime = new Date(order.createdAt).getTime();
    if (Number.isNaN(orderTime)) continue;
    if (orderTime < refTime - rangeDays * DAY_MS || orderTime > refTime + DAY_MS) continue;

    const orderDate = new Date(orderTime).toISOString().slice(0, 10);
    let matchedKey = keys[0];
    for (const k of keys) {
      if (k <= orderDate) matchedKey = k;
    }
    const bucket = buckets.get(matchedKey);
    if (bucket) {
      bucket.orders += 1;
      bucket.revenuePhp += order.totalPhp;
    }
  }

  return keys.map((key) => {
    const entry = buckets.get(key)!;
    return {
      isoDate: key,
      dateLabel: entry.label,
      orders: entry.orders,
      revenuePhp: entry.revenuePhp,
    };
  });
}

export function buildInventoryCategoryStats(inventory: InventoryItem[]) {
  const map = new Map<string, { category: string; onHand: number; reserved: number; available: number; lowCount: number }>();

  for (const item of inventory) {
    const existing = map.get(item.category) || {
      category: item.category,
      onHand: 0,
      reserved: 0,
      available: 0,
      lowCount: 0,
    };
    existing.onHand += item.onHand;
    existing.reserved += item.reserved;
    existing.available += getAvailableStock(item);
    if (getStockHealth(item) !== 'In Stock') existing.lowCount += 1;
    map.set(item.category, existing);
  }

  return Array.from(map.values()).sort((a, b) => b.onHand - a.onHand);
}

export function buildRegionalOrderBreakdown(orders: Order[]) {
  const regions: DeliveryRegion[] = ['Metro Manila', 'Luzon', 'Visayas', 'Mindanao'];
  return regions.map((region) => {
    const matching = orders.filter((o) => o.region === region && o.status !== 'Cancelled');
    return {
      region,
      orders: matching.length,
      revenuePhp: matching.reduce((sum, o) => sum + o.totalPhp, 0),
    };
  });
}

export function buildCourierRegionSla(orders: Order[]) {
  const regionTargetDays: Record<DeliveryRegion, number> = {
    'Metro Manila': 2.5,
    Luzon: 3.5,
    Visayas: 5.0,
    Mindanao: 6.0,
  };
  const regions: DeliveryRegion[] = ['Metro Manila', 'Luzon', 'Visayas', 'Mindanao'];

  return regions.map((region) => {
    const matching = orders.filter((o) => o.region === region && o.status !== 'Cancelled');
    const delivered = matching.filter((o) => o.status === 'Delivered');

    let totalDays = 0;
    let onTimeCount = 0;

    for (const ord of delivered) {
      const start = new Date(ord.createdAt).getTime();
      const deliveredEvent = ord.trackingHistory.find((e) => /delivered/i.test(e.stage));
      const endIso = ord.deliveredAt || deliveredEvent?.timestamp || ord.createdAt;
      const end = new Date(endIso).getTime();
      const days = Number.isFinite(start) && Number.isFinite(end) && end >= start
        ? Math.max(0.5, (end - start) / DAY_MS)
        : regionTargetDays[region] - 0.5;
      totalDays += days;
      if (days <= regionTargetDays[region]) onTimeCount += 1;
    }

    const avgDays = delivered.length > 0 ? Number((totalDays / delivered.length).toFixed(1)) : regionTargetDays[region] - 0.4;
    const onTimePct = delivered.length > 0 ? Math.round((onTimeCount / delivered.length) * 100) : 92;

    return {
      region,
      targetDays: regionTargetDays[region],
      shipments: matching.length,
      deliveredCount: delivered.length,
      avgDays,
      onTimePct,
    };
  });
}

export function buildSkuReorderForecast(
  inventory: InventoryItem[],
  orders: Order[],
  referenceDateIso = '2026-12-28T23:59:59Z'
) {
  const refMs = new Date(referenceDateIso).getTime();
  const soldQtyBySku = new Map<string, number>();

  for (const order of orders) {
    if (order.status === 'Cancelled') continue;
    for (const item of order.items) {
      soldQtyBySku.set(item.sku, (soldQtyBySku.get(item.sku) || 0) + item.quantity);
    }
  }

  return inventory
    .map((item) => {
      const observedUnits = soldQtyBySku.get(item.sku) || 0;
      const baseVelocity =
        item.category === 'Pillows & Accessories'
          ? 3.2
          : item.category === 'Foam Mattresses'
            ? 1.8
            : item.category === 'Orthocare'
              ? 1.1
              : 0.7;
      // Blend observed order velocity over 14-day sample window with baseline store velocity
      const dailyVelocity = Number(Math.max(0.4, baseVelocity + observedUnits / 14).toFixed(1));
      const available = getAvailableStock(item);
      const daysRemaining = available <= 0 ? 0 : Math.floor(available / dailyVelocity);
      const stockoutDateIso = new Date(refMs + daysRemaining * DAY_MS).toISOString();
      const targetCoverDays = 30;
      const recommendedReorderQty = Math.max(0, Math.ceil(dailyVelocity * targetCoverDays - available));
      const urgency: 'Immediate' | 'Soon' | 'Healthy' =
        daysRemaining <= 7 ? 'Immediate' : daysRemaining <= 21 ? 'Soon' : 'Healthy';

      return {
        sku: item.sku,
        name: item.name,
        sizeVariant: item.sizeVariant,
        warehouse: item.warehouse,
        available,
        dailyVelocity,
        daysRemaining,
        stockoutDateIso,
        recommendedReorderQty,
        urgency,
      };
    })
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function buildTicketBreakdowns(inquiries: InquiryTicket[]) {
  const channelMap = new Map<string, number>();
  const categoryMap = new Map<string, number>();

  for (const ticket of inquiries) {
    channelMap.set(ticket.channel, (channelMap.get(ticket.channel) || 0) + 1);
    categoryMap.set(ticket.category, (categoryMap.get(ticket.category) || 0) + 1);
  }

  return {
    byChannel: Array.from(channelMap.entries())
      .map(([channel, count]) => ({ channel, count }))
      .sort((a, b) => b.count - a.count),
    byCategory: Array.from(categoryMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
  };
}

export function buildDispatchManifestRows(orders: Order[]) {
  return orders.map((o) => [
    o.id,
    o.courier,
    o.trackingNumber || 'PENDING',
    o.customerName,
    o.customerPhone,
    o.shippingAddress,
    o.region,
    o.items.map((i) => `${i.sku} x${i.quantity}`).join('; '),
    o.status,
    o.paymentMethod === 'COD' ? o.totalPhp : 0,
    o.eta,
  ]);
}

export function buildShiftSummaryCsv(
  orders: Order[],
  inquiries: InquiryTicket[],
  inventory: InventoryItem[],
  rmaClaims: RmaClaim[],
  nowIso: string
): string {
  const kpis = calculateDashboardKpis(orders, inquiries, inventory);
  const nowMs = new Date(nowIso).getTime();
  const breachedCount = inquiries.filter((t) => calculateSlaState(t, nowMs).state === 'Breached').length;
  const openRmas = rmaClaims.filter((r) => r.status !== 'Completed' && r.status !== 'Denied').length;
  const totalRefunds = orders.reduce((sum, o) => sum + Number(o.refundedPhp || 0), 0);

  return buildCsvDocument(
    ['Metric', 'Value', 'Captured At'],
    [
      ['Store Domain', 'uratex-philippines.myshopify.com', nowIso],
      ['Open Orders (Pending + Processing)', kpis.openOrders, nowIso],
      ['In Transit Shipments', kpis.inTransitOrders, nowIso],
      ['Delivered Orders', kpis.deliveredOrders, nowIso],
      ['Fulfillment Rate (%)', kpis.fulfillmentRate, nowIso],
      ['Gross Revenue (PHP)', kpis.grossRevenuePhp, nowIso],
      ['Total Refunds Issued (PHP)', totalRefunds, nowIso],
      ['Open CS Tickets', kpis.openInquiries, nowIso],
      ['Breached SLA Tickets', breachedCount, nowIso],
      ['Avg Ticket Resolution (Hours)', kpis.avgResolutionHours, nowIso],
      ['Open RMA Claims', openRmas, nowIso],
      ['Total Units On Hand', kpis.totalUnitsOnHand, nowIso],
      ['Low / Out of Stock SKUs', kpis.lowStockSkus, nowIso],
    ]
  );
}

/**
 * Neutralize spreadsheet formula injection characters before quoting CSV cells.
 */
export function escapeCsvCell(value: string | number | undefined | null): string {
  const raw = String(value ?? '');
  const trimmedLeading = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = trimmedLeading.replaceAll('"', '""');
  return `"${escaped}"`;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<string | number | undefined | null>>): string {
  const headerLine = headers.map((h) => escapeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(','));
  return [headerLine, ...dataLines].join('\n');
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export type OrderDeliverySlaState = 'On Track' | 'At Risk' | 'Overdue' | 'Exception' | 'Delivered';

export interface OrderSlaInfo {
  state: OrderDeliverySlaState;
  elapsedHours: number;
  targetHours: number;
  remainingHours: number;
}

const REGION_SLA_HOURS: Record<DeliveryRegion, number> = {
  'Metro Manila': 48,
  Luzon: 96,
  Visayas: 144,
  Mindanao: 168,
};

export function getOrderSlaInfo(order: Order, nowMs = Date.now()): OrderSlaInfo {
  const targetHours = REGION_SLA_HOURS[order.region] || 96;
  const startMs = new Date(order.createdAt).getTime();
  const safeStart = Number.isFinite(startMs) ? startMs : nowMs;

  if (order.status === 'Delivered') {
    const deliveredMs = order.deliveredAt ? new Date(order.deliveredAt).getTime() : nowMs;
    const elapsed = Math.max(0.5, (deliveredMs - safeStart) / HOUR_MS);
    return {
      state: 'Delivered',
      elapsedHours: Number(elapsed.toFixed(1)),
      targetHours,
      remainingHours: Number((targetHours - elapsed).toFixed(1)),
    };
  }

  if (order.trackingException && !order.trackingException.resolvedAt) {
    const elapsed = Math.max(0, (nowMs - safeStart) / HOUR_MS);
    return {
      state: 'Exception',
      elapsedHours: Number(elapsed.toFixed(1)),
      targetHours,
      remainingHours: Number((targetHours - elapsed).toFixed(1)),
    };
  }

  const elapsed = Math.max(0, (nowMs - safeStart) / HOUR_MS);
  const remaining = targetHours - elapsed;
  let state: OrderDeliverySlaState = 'On Track';
  if (remaining < 0) state = 'Overdue';
  else if (remaining <= targetHours * 0.25) state = 'At Risk';

  return {
    state,
    elapsedHours: Number(elapsed.toFixed(1)),
    targetHours,
    remainingHours: Number(remaining.toFixed(1)),
  };
}

export function formatDurationHours(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return '—';
  if (hours < 1) {
    return `${Math.max(1, Math.round(hours * 60))}m`;
  }
  if (hours < 48) {
    return `${hours.toFixed(hours < 10 ? 1 : 0)}h`;
  }
  const days = hours / 24;
  return `${days.toFixed(1)}d`;
}

export interface AgentFulfillmentMetric {
  agent: string;
  ordersHandled: number;
  fulfilledCount: number;
  avgFirstResponseHours: number | null;
  avgFulfillHours: number | null;
  fastestFulfillHours: number | null;
  slowestFulfillHours: number | null;
}

export interface FulfillmentDurationBucket {
  label: string;
  count: number;
  pct: number;
}

export interface SlowUnfulfilledOrder {
  orderId: string;
  customerName: string;
  region: DeliveryRegion;
  fulfillmentStatus: FulfillmentStatus;
  waitingHours: number;
  targetHours: number;
  isOverdue: boolean;
}

export interface OrderFulfillmentAnalytics {
  measuredFulfilledCount: number;
  measuredResponseCount: number;
  avgFirstResponseHours: number | null;
  medianFirstResponseHours: number | null;
  avgFulfillHours: number | null;
  medianFulfillHours: number | null;
  within24hPct: number;
  buckets: FulfillmentDurationBucket[];
  byRegion: Array<{
    region: DeliveryRegion;
    fulfilledCount: number;
    avgFulfillHours: number | null;
    avgFirstResponseHours: number | null;
  }>;
  byAgent: AgentFulfillmentMetric[];
  slowestOpen: SlowUnfulfilledOrder[];
}

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function averageOf(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function calculateOrderFulfillmentAnalytics(
  orders: Order[],
  inquiries: InquiryTicket[] = [],
  nowMs = Date.now()
): OrderFulfillmentAnalytics {
  const inquiriesByOrder = new Map<string, InquiryTicket[]>();
  for (const ticket of inquiries) {
    if (!ticket.orderId) continue;
    const key = ticket.orderId.toLowerCase();
    const list = inquiriesByOrder.get(key) || [];
    list.push(ticket);
    inquiriesByOrder.set(key, list);
  }

  const fulfillHoursList: number[] = [];
  const responseHoursList: number[] = [];
  const regionMap = new Map<
    DeliveryRegion,
    { fulfill: number[]; response: number[]; fulfilledCount: number }
  >();
  const agentMap = new Map<
    string,
    { handled: Set<string>; fulfill: number[]; response: number[]; fulfilledCount: number }
  >();
  const slowestOpen: SlowUnfulfilledOrder[] = [];

  for (const order of orders) {
    if (order.status === 'Cancelled') continue;
    const startMs = new Date(order.createdAt).getTime();
    if (!Number.isFinite(startMs)) continue;

    // 1. First CS response time: earliest staff comment, note, inquiry agent reply, or fulfillment action
    const candidateResponses: Array<{ ms: number; actor: string }> = [];
    for (const note of order.notes || []) {
      const ms = new Date(note.createdAt).getTime();
      if (Number.isFinite(ms) && ms >= startMs) {
        candidateResponses.push({ ms, actor: note.author || 'Staff' });
      }
    }
    for (const ev of order.timeline || []) {
      if (ev.type === 'comment' || ev.type === 'note' || ev.type === 'fulfillment' || ev.type === 'rma') {
        const ms = new Date(ev.timestamp).getTime();
        if (Number.isFinite(ms) && ms >= startMs) {
          candidateResponses.push({ ms, actor: ev.author || 'Staff' });
        }
      }
    }
    const linkedTickets = inquiriesByOrder.get(order.id.toLowerCase()) || [];
    for (const ticket of linkedTickets) {
      for (const msg of ticket.messages || []) {
        if (msg.senderRole === 'agent' || msg.senderRole === 'internal') {
          const ms = new Date(msg.createdAt).getTime();
          if (Number.isFinite(ms) && ms >= startMs) {
            candidateResponses.push({ ms, actor: msg.senderName || ticket.assignee || 'CS Agent' });
          }
        }
      }
    }
    candidateResponses.sort((a, b) => a.ms - b.ms);
    const firstResp = candidateResponses[0];
    const responseHours = firstResp ? Math.max(0.05, (firstResp.ms - startMs) / HOUR_MS) : null;

    // 2. Time to fulfill
    const fStatus = getFulfillmentStatus(order);
    let fulfilledMs: number | null = null;
    let fulfilledActor = '';

    if (order.fulfillments && order.fulfillments.length > 0) {
      const sorted = [...order.fulfillments].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const ms = new Date(sorted[0].createdAt).getTime();
      if (Number.isFinite(ms) && ms >= startMs) {
        fulfilledMs = ms;
        fulfilledActor = sorted[0].fulfilledBy || 'Operations';
      }
    }
    if (fulfilledMs === null) {
      const tlFulfill = (order.timeline || []).find((ev) => ev.type === 'fulfillment');
      if (tlFulfill) {
        const ms = new Date(tlFulfill.timestamp).getTime();
        if (Number.isFinite(ms) && ms >= startMs) {
          fulfilledMs = ms;
          fulfilledActor = tlFulfill.author || 'Operations';
        }
      }
    }
    if (fulfilledMs === null && (fStatus === 'Fulfilled' || order.status === 'Shipped' || order.status === 'Delivered')) {
      const dispatchEvent = (order.trackingHistory || []).find((t) =>
        /dispatch|shipped|picked up|in transit|fulfilled|delivered/i.test(t.stage)
      );
      if (dispatchEvent) {
        const ms = new Date(dispatchEvent.timestamp).getTime();
        if (Number.isFinite(ms) && ms >= startMs) {
          fulfilledMs = ms;
          fulfilledActor = order.courier || 'Operations';
        }
      } else if (order.deliveredAt) {
        const ms = new Date(order.deliveredAt).getTime();
        if (Number.isFinite(ms) && ms >= startMs) {
          fulfilledMs = ms;
          fulfilledActor = order.courier || 'Operations';
        }
      }
    }

    const fulfillHours = fulfilledMs !== null ? Math.max(0.1, (fulfilledMs - startMs) / HOUR_MS) : null;

    const regEntry = regionMap.get(order.region) || { fulfill: [], response: [], fulfilledCount: 0 };
    if (responseHours !== null) {
      responseHoursList.push(responseHours);
      regEntry.response.push(responseHours);
    }
    if (fulfillHours !== null) {
      fulfillHoursList.push(fulfillHours);
      regEntry.fulfill.push(fulfillHours);
      regEntry.fulfilledCount += 1;
    }
    regionMap.set(order.region, regEntry);

    if (firstResp?.actor) {
      const ag = agentMap.get(firstResp.actor) || {
        handled: new Set<string>(),
        fulfill: [],
        response: [],
        fulfilledCount: 0,
      };
      ag.handled.add(order.id);
      if (responseHours !== null) ag.response.push(responseHours);
      agentMap.set(firstResp.actor, ag);
    }
    if (fulfillHours !== null) {
      const actorName = fulfilledActor || firstResp?.actor || 'CS / Fulfillment';
      const ag = agentMap.get(actorName) || {
        handled: new Set<string>(),
        fulfill: [],
        response: [],
        fulfilledCount: 0,
      };
      ag.handled.add(order.id);
      ag.fulfill.push(fulfillHours);
      ag.fulfilledCount += 1;
      agentMap.set(actorName, ag);
    }

    if (fStatus === 'Unfulfilled' || fStatus === 'Partially fulfilled') {
      const sla = getOrderSlaInfo(order, nowMs);
      slowestOpen.push({
        orderId: order.id,
        customerName: order.customerName,
        region: order.region,
        fulfillmentStatus: fStatus,
        waitingHours: sla.elapsedHours,
        targetHours: sla.targetHours,
        isOverdue: sla.remainingHours < 0,
      });
    }
  }

  const bucketDefs = [
    { label: 'Under 4h', min: 0, max: 4 },
    { label: '4h – 12h', min: 4, max: 12 },
    { label: '12h – 24h', min: 12, max: 24 },
    { label: '24h – 48h', min: 24, max: 48 },
    { label: 'Over 48h', min: 48, max: Infinity },
  ];
  const buckets: FulfillmentDurationBucket[] = bucketDefs.map((b) => {
    const count = fulfillHoursList.filter((h) => h >= b.min && h < b.max).length;
    return {
      label: b.label,
      count,
      pct: fulfillHoursList.length > 0 ? Math.round((count / fulfillHoursList.length) * 100) : 0,
    };
  });

  const within24hCount = fulfillHoursList.filter((h) => h <= 24).length;
  const regions: DeliveryRegion[] = ['Metro Manila', 'Luzon', 'Visayas', 'Mindanao'];

  const byAgent: AgentFulfillmentMetric[] = Array.from(agentMap.entries())
    .map(([agent, data]) => ({
      agent,
      ordersHandled: data.handled.size,
      fulfilledCount: data.fulfilledCount,
      avgFirstResponseHours: averageOf(data.response),
      avgFulfillHours: averageOf(data.fulfill),
      fastestFulfillHours: data.fulfill.length > 0 ? Math.min(...data.fulfill) : null,
      slowestFulfillHours: data.fulfill.length > 0 ? Math.max(...data.fulfill) : null,
    }))
    .sort((a, b) => b.fulfilledCount - a.fulfilledCount || b.ordersHandled - a.ordersHandled);

  return {
    measuredFulfilledCount: fulfillHoursList.length,
    measuredResponseCount: responseHoursList.length,
    avgFirstResponseHours: averageOf(responseHoursList),
    medianFirstResponseHours: medianOf(responseHoursList),
    avgFulfillHours: averageOf(fulfillHoursList),
    medianFulfillHours: medianOf(fulfillHoursList),
    within24hPct:
      fulfillHoursList.length > 0 ? Math.round((within24hCount / fulfillHoursList.length) * 100) : 0,
    buckets,
    byRegion: regions.map((region) => {
      const entry = regionMap.get(region);
      return {
        region,
        fulfilledCount: entry?.fulfilledCount || 0,
        avgFulfillHours: entry ? averageOf(entry.fulfill) : null,
        avgFirstResponseHours: entry ? averageOf(entry.response) : null,
      };
    }),
    byAgent,
    slowestOpen: slowestOpen.sort((a, b) => b.waitingHours - a.waitingHours).slice(0, 8),
  };
}
