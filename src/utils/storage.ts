import { PortalState } from '../types/portal';
import { createInitialPortalState } from '../data/seedData';

const STORAGE_KEY = 'uratex_cs_portal_state_v1';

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
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in constrained environments
  }
}

export function resetPortalState(): PortalState {
  const fresh = createInitialPortalState();
  savePortalState(fresh);
  return fresh;
}
