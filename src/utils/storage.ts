import { PortalState } from '../types/portal';
import {
  createInitialPortalState,
  INITIAL_AUDIT_SESSIONS,
  INITIAL_CANNED_REPLIES,
  INITIAL_CUSTOMER_NOTES,
  INITIAL_INQUIRIES,
  INITIAL_INVENTORY,
  INITIAL_ORDERS,
  INITIAL_RMA_CLAIMS,
  INITIAL_STOCK_LOGS,
  INITIAL_STOCK_TRANSFERS,
} from '../data/seedData';

const STORAGE_KEY = 'uratex_cs_portal_state_v1';

const SAMPLE_ORDER_KEYS = new Set(INITIAL_ORDERS.map((o) => `${o.id}::${o.shopifyOrderId}`));
function isSampleOrder(order: { id: string; shopifyOrderId: string }): boolean {
  return SAMPLE_ORDER_KEYS.has(`${order.id}::${order.shopifyOrderId}`);
}
const SAMPLE_INQUIRY_IDS = new Set(INITIAL_INQUIRIES.map((i) => i.id));
const SAMPLE_INVENTORY_SKUS = new Set(INITIAL_INVENTORY.map((i) => i.sku));
const SAMPLE_STOCK_LOG_IDS = new Set(INITIAL_STOCK_LOGS.map((l) => l.id));
const SAMPLE_REPLY_IDS = new Set(INITIAL_CANNED_REPLIES.map((r) => r.id));
const SAMPLE_RMA_IDS = new Set(INITIAL_RMA_CLAIMS.map((r) => r.id));
const SAMPLE_TRANSFER_IDS = new Set(INITIAL_STOCK_TRANSFERS.map((t) => t.id));
const SAMPLE_AUDIT_IDS = new Set(INITIAL_AUDIT_SESSIONS.map((a) => a.id));
const SAMPLE_NOTE_IDS = new Set(INITIAL_CUSTOMER_NOTES.map((n) => n.id));

export interface SampleDataSummary {
  orders: number;
  inquiries: number;
  inventory: number;
  stockLogs: number;
  cannedReplies: number;
  rmaClaims: number;
  stockTransfers: number;
  auditSessions: number;
  customerNotes: number;
  total: number;
  maxTotal: number;
  missing: number;
}

const SAMPLE_MAX_TOTAL =
  INITIAL_ORDERS.length +
  INITIAL_INQUIRIES.length +
  INITIAL_INVENTORY.length +
  INITIAL_STOCK_LOGS.length +
  INITIAL_CANNED_REPLIES.length +
  INITIAL_RMA_CLAIMS.length +
  INITIAL_STOCK_TRANSFERS.length +
  INITIAL_AUDIT_SESSIONS.length +
  INITIAL_CUSTOMER_NOTES.length;

function mergeByKey<T>(existing: T[], incoming: T[], getKey: (item: T) => string): T[] {
  const seen = new Set(existing.map(getKey));
  const additions = incoming.filter((item) => !seen.has(getKey(item)));
  return additions.length > 0 ? [...existing, ...additions] : existing;
}

export function countSampleData(state: PortalState): SampleDataSummary {
  const orders = state.orders.filter(isSampleOrder).length;
  const inquiries = state.inquiries.filter((i) => SAMPLE_INQUIRY_IDS.has(i.id)).length;
  const inventory = state.inventory.filter((i) => SAMPLE_INVENTORY_SKUS.has(i.sku)).length;
  const stockLogs = state.stockLogs.filter((l) => SAMPLE_STOCK_LOG_IDS.has(l.id)).length;
  const cannedReplies = state.cannedReplies.filter((r) => SAMPLE_REPLY_IDS.has(r.id)).length;
  const rmaClaims = state.rmaClaims.filter((r) => SAMPLE_RMA_IDS.has(r.id)).length;
  const stockTransfers = state.stockTransfers.filter((t) => SAMPLE_TRANSFER_IDS.has(t.id)).length;
  const auditSessions = state.auditSessions.filter((a) => SAMPLE_AUDIT_IDS.has(a.id)).length;
  const customerNotes = state.customerNotes.filter((n) => SAMPLE_NOTE_IDS.has(n.id)).length;

  const total =
    orders +
    inquiries +
    inventory +
    stockLogs +
    cannedReplies +
    rmaClaims +
    stockTransfers +
    auditSessions +
    customerNotes;

  return {
    orders,
    inquiries,
    inventory,
    stockLogs,
    cannedReplies,
    rmaClaims,
    stockTransfers,
    auditSessions,
    customerNotes,
    total,
    maxTotal: SAMPLE_MAX_TOTAL,
    missing: Math.max(0, SAMPLE_MAX_TOTAL - total),
  };
}

export function removeSampleData(current: PortalState): PortalState {
  return {
    orders: current.orders.filter((o) => !isSampleOrder(o)),
    inquiries: current.inquiries.filter((i) => !SAMPLE_INQUIRY_IDS.has(i.id)),
    inventory: current.inventory.filter((i) => !SAMPLE_INVENTORY_SKUS.has(i.sku)),
    stockLogs: current.stockLogs.filter((l) => !SAMPLE_STOCK_LOG_IDS.has(l.id)),
    cannedReplies: current.cannedReplies.filter((r) => !SAMPLE_REPLY_IDS.has(r.id)),
    rmaClaims: current.rmaClaims.filter((r) => !SAMPLE_RMA_IDS.has(r.id)),
    stockTransfers: current.stockTransfers.filter((t) => !SAMPLE_TRANSFER_IDS.has(t.id)),
    auditSessions: current.auditSessions.filter((a) => !SAMPLE_AUDIT_IDS.has(a.id)),
    customerNotes: current.customerNotes.filter((n) => !SAMPLE_NOTE_IDS.has(n.id)),
    lastSyncedAt: current.lastSyncedAt,
  };
}

export function addSampleData(current: PortalState): PortalState {
  const seed = createInitialPortalState();
  return {
    orders: mergeByKey(current.orders, seed.orders, (o) => o.id),
    inquiries: mergeByKey(current.inquiries, seed.inquiries, (i) => i.id),
    inventory: mergeByKey(current.inventory, seed.inventory, (i) => i.sku),
    stockLogs: mergeByKey(current.stockLogs, seed.stockLogs, (l) => l.id),
    cannedReplies: mergeByKey(current.cannedReplies, seed.cannedReplies, (r) => r.id),
    rmaClaims: mergeByKey(current.rmaClaims, seed.rmaClaims, (r) => r.id),
    stockTransfers: mergeByKey(current.stockTransfers, seed.stockTransfers, (t) => t.id),
    auditSessions: mergeByKey(current.auditSessions, seed.auditSessions, (a) => a.id),
    customerNotes: mergeByKey(current.customerNotes, seed.customerNotes, (n) => n.id),
    lastSyncedAt: current.lastSyncedAt || seed.lastSyncedAt,
  };
}

export function hydratePortalState(parsed: Partial<PortalState> | null | undefined): PortalState {
  const fallback = createInitialPortalState();
  if (
    !parsed ||
    !Array.isArray(parsed.orders) ||
    !Array.isArray(parsed.inquiries) ||
    !Array.isArray(parsed.inventory)
  ) {
    return fallback;
  }

  return {
    orders: parsed.orders.map((o) => ({
      ...o,
      refundedPhp: typeof o.refundedPhp === 'number' ? o.refundedPhp : 0,
      refunds: Array.isArray(o.refunds) ? o.refunds : [],
    })),
    inquiries: parsed.inquiries,
    inventory: parsed.inventory,
    stockLogs: Array.isArray(parsed.stockLogs) ? parsed.stockLogs : fallback.stockLogs,
    cannedReplies: Array.isArray(parsed.cannedReplies) ? parsed.cannedReplies : fallback.cannedReplies,
    rmaClaims: Array.isArray(parsed.rmaClaims) ? parsed.rmaClaims : fallback.rmaClaims,
    stockTransfers: Array.isArray(parsed.stockTransfers) ? parsed.stockTransfers : fallback.stockTransfers,
    auditSessions: Array.isArray(parsed.auditSessions) ? parsed.auditSessions : fallback.auditSessions,
    customerNotes: Array.isArray(parsed.customerNotes) ? parsed.customerNotes : fallback.customerNotes,
    lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : fallback.lastSyncedAt,
  };
}

export function loadPortalState(): PortalState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialPortalState();
    const parsed = JSON.parse(raw) as Partial<PortalState>;
    return hydratePortalState(parsed);
  } catch {
    return createInitialPortalState();
  }
}

export function savePortalState(state: PortalState): void {
  try {
    const serialized = JSON.stringify(state);
    if (serialized.length <= 3_000_000) {
      window.localStorage.setItem(STORAGE_KEY, serialized);
      return;
    }
    const slim: PortalState = { ...state, orders: state.orders.slice(0, 250) };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
  } catch {
    // Ignore storage quota errors in constrained environments
  }
}

export function resetPortalState(): PortalState {
  const fresh = createInitialPortalState();
  savePortalState(fresh);
  return fresh;
}
