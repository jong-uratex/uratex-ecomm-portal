import { PortalState } from '../types/portal';
import { createInitialPortalState } from '../data/seedData';

const STORAGE_KEY = 'uratex_cs_portal_state_v1';

export function loadPortalState(): PortalState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialPortalState();
    const parsed = JSON.parse(raw) as Partial<PortalState>;
    if (
      !parsed ||
      !Array.isArray(parsed.orders) ||
      !Array.isArray(parsed.inquiries) ||
      !Array.isArray(parsed.inventory)
    ) {
      return createInitialPortalState();
    }
    const fallback = createInitialPortalState();
    return {
      orders: parsed.orders,
      inquiries: parsed.inquiries,
      inventory: parsed.inventory,
      stockLogs: Array.isArray(parsed.stockLogs) ? parsed.stockLogs : fallback.stockLogs,
      cannedReplies: Array.isArray(parsed.cannedReplies) ? parsed.cannedReplies : fallback.cannedReplies,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : fallback.lastSyncedAt,
    };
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
