import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AnalyticsView } from './components/AnalyticsView';
import { UserSettingsModal } from './components/UserSettingsModal';
import { CustomersView } from './components/CustomersView';
import { InquiriesView } from './components/InquiriesView';
import { InventoryView } from './components/InventoryView';
import { LoginView } from './components/LoginView';
import { OrdersView } from './components/OrdersView';
import { OverviewView } from './components/OverviewView';
import { RmaView } from './components/RmaView';
import { SecurityView } from './components/SecurityView';
import { SettingsView } from './components/SettingsView';
import { TrackingView } from './components/TrackingView';
import { UsersView } from './components/UsersView';
import {
  AuditLine,
  AuthUser,
  DeliveryRegion,
  InquiryCategory,
  InquiryPriority,
  InquiryTicket,
  Order,
  OrderFulfillmentItem,
  OrderFulfillmentRecord,
  PortalState,
  PortalView,
  RmaClaim,
  RmaType,
  ShopifyCredentialsStatus,
  ShopifyStatusResponse,
  TrackingExceptionInfo,
  TransferStatus,
  WarehouseHub,
  WebhookEventSummary,
} from './types/portal';
import { fetchCurrentUser, fetchRbacConfig, loginWithPassword, logoutSession, setOnUnauthorized } from './utils/authApi';
import { AnalyticsReportId } from './utils/analyticsReports';
import { canAccessView, hasPermission, setActiveRbacConfig } from './utils/rbac';
import {
  applyAuditCommit,
  applyHubTransfer,
  applyOrderRefund,
  applyStockAdjustment,
  autoEscalateOverdueTickets,
  calculateDashboardKpis,
} from './utils/portalLogic';
import {
  cancelShopifyOrder,
  clearShopifyCredentials,
  fetchShopifyCredentials,
  fetchShopifyStatus,
  fetchWorkspaceD1,
  fulfillShopifyOrder,
  generateShopifyToken,
  patchShopifyOrder,
  pullShopifyInventory,
  pushShopifyInventory,
  refundShopifyOrder,
  saveShopifyCredentials,
  saveWorkspaceD1,
  syncAllShopifyData,
  WorkspaceDirtyPayload,
} from './utils/shopifyApi';

function diffIdsByRef<T>(prevList: T[], nextList: T[], getId: (item: T) => string): string[] {
  const prevById = new Map<string, T>();
  for (const item of prevList) {
    prevById.set(getId(item), item);
  }
  const changed: string[] = [];
  for (const item of nextList) {
    const id = getId(item);
    if (prevById.get(id) !== item) {
      changed.push(id);
    }
  }
  return changed;
}

function diffWorkspaceDirty(prev: PortalState | null, next: PortalState): WorkspaceDirtyPayload {
  if (!prev) return { full: true };
  return {
    orderIds: diffIdsByRef(prev.orders, next.orders, (o) => o.id),
    skus: diffIdsByRef(prev.inventory, next.inventory, (i) => i.sku),
    ticketIds: diffIdsByRef(prev.inquiries, next.inquiries, (t) => t.id),
    rmaIds: diffIdsByRef(prev.rmaClaims, next.rmaClaims, (r) => r.id),
    transferIds: diffIdsByRef(prev.stockTransfers, next.stockTransfers, (t) => t.id),
    auditIds: diffIdsByRef(prev.auditSessions, next.auditSessions, (a) => a.id),
  };
}
import {
  addSampleData,
  countSampleData,
  hydratePortalState,
  loadPortalState,
  removeSampleData,
  resetPortalState,
  savePortalState,
} from './utils/storage';

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [showUserSettings, setShowUserSettings] = useState(false);

  const [portalState, setPortalState] = useState<PortalState>(() => loadPortalState());
  const [activeView, setActiveView] = useState<PortalView>('overview');
  const [activeAnalyticsReport, setActiveAnalyticsReport] = useState<AnalyticsReportId>('overview');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [shopifyStatus, setShopifyStatus] = useState<ShopifyStatusResponse | null>(null);
  const [credentialsStatus, setCredentialsStatus] = useState<ShopifyCredentialsStatus | null>(null);
  const [d1Bound, setD1Bound] = useState(false);
  const [d1SaveStatus, setD1SaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [d1SaveError, setD1SaveError] = useState<string | null>(null);
  const [webhookEvents, setWebhookEvents] = useState<WebhookEventSummary[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgressLabel, setSyncProgressLabel] = useState<string>('Syncing...');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const d1HydratedRef = useRef(false);
  const portalStateRef = useRef<PortalState>(portalState);
  const lastSavedStateRef = useRef<PortalState | null>(null);

  useEffect(() => {
    portalStateRef.current = portalState;
  }, [portalState]);

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  // Register global 401 session-expiry handler
  useEffect(() => {
    setOnUnauthorized(() => {
      setCurrentUser(null);
      setShopifyStatus(null);
      setCredentialsStatus(null);
      d1HydratedRef.current = false;
      setAuthNotice('Your session expired. Please sign in again.');
    });
    return () => setOnUnauthorized(null);
  }, []);

  const handleLogin = useCallback(async (email: string, password: string) => {
    const session = await loginWithPassword(email, password);
    setAuthNotice(null);
    setActiveView('overview');
    setCurrentUser(session.user);
    setToastMessage(`Welcome back, ${session.user.fullName}.`);
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutSession();
    setActiveRbacConfig(null);
    setCurrentUser(null);
    setShopifyStatus(null);
    setCredentialsStatus(null);
    setSelectedOrderId(null);
    setSelectedTicketId(null);
    setShowUserSettings(false);
    d1HydratedRef.current = false;
    setActiveView('overview');
    setAuthNotice('You have been signed out.');
  }, []);

  const handleNavigate = useCallback(
    (view: PortalView) => {
      if (!currentUser) return;
      if (!canAccessView(currentUser, view)) {
        notify('You do not have permission to open that section.');
        return;
      }
      setActiveView(view);
    },
    [currentUser, notify]
  );

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4500);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Always mirror workspace changes locally when signed in with write permission
  useEffect(() => {
    if (!currentUser || !hasPermission(currentUser, 'workspace:write')) return;
    savePortalState(portalState);
  }, [portalState, currentUser]);

  // Cloudflare D1 hydration after sign-in (falls back gracefully to localStorage when unbound)
  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    void (async () => {
      const ws = await fetchWorkspaceD1();
      if (!active) return;
      setD1Bound(ws.d1Bound);
      setWebhookEvents(ws.webhookEvents);
      if (ws.error) {
        setD1SaveStatus('error');
        setD1SaveError(ws.error);
        notify(`Cloudflare D1 load error: ${ws.error}`);
      } else if (ws.d1Bound && ws.state) {
        const hydrated = hydratePortalState(ws.state);
        lastSavedStateRef.current = hydrated;
        portalStateRef.current = hydrated;
        setPortalState(hydrated);
        setD1SaveStatus('saved');
        setD1SaveError(null);

        // Automatically backfill relational D1 SQL tables (orders, inventory_items, etc.) if empty/mismatched
        if (ws.needsTableBackfill && hasPermission(currentUser, 'workspace:write')) {
          void (async () => {
            setD1SaveStatus('saving');
            const backfillRes = await saveWorkspaceD1(hydrated, { full: true });
            if (!active) return;
            if (backfillRes.saved) {
              setD1SaveStatus('saved');
              setD1SaveError(null);
            } else if (backfillRes.d1Bound) {
              setD1SaveStatus('error');
              setD1SaveError(backfillRes.error || 'Failed to backfill Cloudflare D1 SQL tables.');
            }
          })();
        }
      }
      d1HydratedRef.current = true;
    })();
    return () => {
      active = false;
    };
  }, [currentUser, notify]);

  // Load active RBAC config after sign-in
  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    void (async () => {
      try {
        const config = await fetchRbacConfig();
        if (!active) return;
        setActiveRbacConfig(config);
      } catch {
        // Keep default RBAC role definitions if endpoint unavailable
      }
    })();
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  // Debounced PUT /api/workspace when D1 is bound and user can write
  useEffect(() => {
    if (!currentUser || !d1Bound || !d1HydratedRef.current) return;
    if (!hasPermission(currentUser, 'workspace:write')) return;
    if (lastSavedStateRef.current === portalState) return;
    const prevSnapshot = lastSavedStateRef.current;
    const targetState = portalState;
    const dirty = diffWorkspaceDirty(prevSnapshot, targetState);
    const timer = window.setTimeout(() => {
      void (async () => {
        setD1SaveStatus('saving');
        const res = await saveWorkspaceD1(targetState, dirty);
        if (res.saved) {
          lastSavedStateRef.current = targetState;
          setD1SaveStatus('saved');
          setD1SaveError(null);
        } else if (res.d1Bound) {
          setD1SaveStatus('error');
          setD1SaveError(res.error || 'Failed to save workspace to Cloudflare D1.');
          notify(res.error || 'Failed to save workspace to Cloudflare D1.');
        }
      })();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [portalState, d1Bound, currentUser, notify]);

  const refreshShopifyStatus = useCallback(async () => {
    if (!currentUser) return;
    const status = await fetchShopifyStatus();
    setShopifyStatus(status);
    if (hasPermission(currentUser, 'shopify:credentials')) {
      const creds = await fetchShopifyCredentials();
      setCredentialsStatus(creds);
    } else {
      setCredentialsStatus(null);
    }
  }, [currentUser]);

  const handleRbacUpdated = useCallback(async () => {
    const refreshed = await fetchCurrentUser();
    if (refreshed) {
      setCurrentUser(refreshed);
    }
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    void refreshShopifyStatus();
  }, [currentUser, refreshShopifyStatus]);

  const handleSaveCredentials = useCallback(
    async (payload: { storeUrl: string; clientId: string; clientSecret?: string; apiVersion: string }) => {
      const updated = await saveShopifyCredentials(payload);
      setCredentialsStatus(updated);
      notify(updated.message || 'Shopify credentials saved.');
      return updated;
    },
    [notify]
  );

  const handleGenerateToken = useCallback(async () => {
    const updated = await generateShopifyToken();
    setCredentialsStatus(updated);
    const status = await fetchShopifyStatus();
    setShopifyStatus(status);
    notify(updated.message || 'Generated and stored new Shopify access token.');
    return updated;
  }, [notify]);

  const handleClearCredentials = useCallback(async () => {
    const updated = await clearShopifyCredentials();
    setCredentialsStatus(updated);
    const status = await fetchShopifyStatus();
    setShopifyStatus(status);
    notify(updated.message || 'Stored Shopify credentials cleared.');
    return updated;
  }, [notify]);

  const kpis = useMemo(
    () =>
      calculateDashboardKpis(portalState.orders, portalState.inquiries, portalState.inventory),
    [portalState.orders, portalState.inquiries, portalState.inventory]
  );

  const openRmaCount = useMemo(
    () => portalState.rmaClaims.filter((r) => r.status !== 'Completed' && r.status !== 'Denied').length,
    [portalState.rmaClaims]
  );

  const handleSyncShopify = useCallback(async () => {
    setIsSyncing(true);
    setSyncProgressLabel('Syncing...');
    try {
      const result = await syncAllShopifyData((label) => {
        setSyncProgressLabel(label);
      });
      const nowIso = result.syncedAt || new Date().toISOString();
      const prev = portalStateRef.current;

      let nextState: PortalState;
      if (!result.live) {
        nextState = { ...prev, lastSyncedAt: nowIso };
      } else {
        const incomingOrders = result.orders as Order[];
        const incomingOrderIds = new Set(incomingOrders.map((o) => o.id));
        const mergedOrders =
          incomingOrders.length > 0
            ? [
                ...incomingOrders,
                ...prev.orders.filter((existing) => !incomingOrderIds.has(existing.id)),
              ].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
            : prev.orders;

        let mergedInventory = prev.inventory;
        if (result.inventory.length > 0) {
          const existingBySku = new Map(prev.inventory.map((item) => [item.sku, item]));
          const seenSkus = new Set<string>();
          const nextInventory = result.inventory.map((incoming) => {
            seenSkus.add(incoming.sku);
            const prevItem = existingBySku.get(incoming.sku);
            if (!prevItem) return incoming;
            return {
              ...prevItem,
              name: incoming.name,
              sizeVariant: incoming.sizeVariant,
              onHand: incoming.onHand,
              unitPricePhp: incoming.unitPricePhp,
              imageUrl: incoming.imageUrl || prevItem.imageUrl,
              lastRestocked: incoming.lastRestocked,
            };
          });
          // Deduplicate SKUs if Shopify returned duplicate variant SKUs
          const deduped = new Map(nextInventory.map((item) => [item.sku, item]));
          for (const existing of prev.inventory) {
            if (!seenSkus.has(existing.sku)) {
              deduped.set(existing.sku, existing);
            }
          }
          mergedInventory = Array.from(deduped.values());
        }

        nextState = {
          ...prev,
          orders: mergedOrders,
          inventory: mergedInventory,
          lastSyncedAt: nowIso,
        };
      }

      portalStateRef.current = nextState;
      setPortalState(nextState);

      if (d1Bound && currentUser && hasPermission(currentUser, 'workspace:write')) {
        setSyncProgressLabel('Saving to D1...');
        setD1SaveStatus('saving');
        const saveRes = await saveWorkspaceD1(nextState, { full: true });
        if (saveRes.saved) {
          lastSavedStateRef.current = nextState;
          setD1SaveStatus('saved');
          setD1SaveError(null);
          const countSummary =
            typeof saveRes.savedOrdersCount === 'number'
              ? ` Saved ${saveRes.savedOrdersCount.toLocaleString('en-US')} orders${
                  typeof saveRes.savedInventoryCount === 'number'
                    ? ` and ${saveRes.savedInventoryCount.toLocaleString('en-US')} SKUs`
                    : ''
                } to Cloudflare D1.`
              : ' Saved to Cloudflare D1.';
          notify(`${result.message}${countSummary}`);
        } else if (saveRes.d1Bound) {
          setD1SaveStatus('error');
          setD1SaveError(saveRes.error || 'Failed to save synced orders to Cloudflare D1.');
          notify(`${result.message} Warning: D1 save failed — ${saveRes.error || 'unknown error'}`);
        } else {
          notify(result.message);
        }
      } else {
        notify(result.message);
      }

      await refreshShopifyStatus();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reach Shopify sync endpoint.');
    } finally {
      setIsSyncing(false);
      setSyncProgressLabel('Syncing...');
    }
  }, [notify, refreshShopifyStatus, d1Bound, currentUser]);

  const handleUpdateOrder = useCallback(
    async (
      orderId: string,
      updates: Partial<
        Pick<
          Order,
          | 'status'
          | 'fulfillmentStatus'
          | 'courier'
          | 'trackingNumber'
          | 'trackingUrl'
          | 'shippingAddress'
          | 'billingAddress'
          | 'eta'
          | 'tags'
          | 'additionalDetails'
        >
      >
    ) => {
      const existing = portalState.orders.find((o) => o.id === orderId);
      if (!existing) return;

      const actorName = currentUser?.fullName || 'CS Team';
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const nextHistory =
            updates.status && updates.status !== o.status
              ? [
                  ...o.trackingHistory,
                  {
                    id: `t-${Date.now()}`,
                    stage: `Status updated to ${updates.status}`,
                    location: updates.courier || o.courier,
                    timestamp: nowIso,
                    detail: updates.trackingNumber
                      ? `Tracking: ${updates.trackingNumber}`
                      : `Updated by ${actorName}.`,
                  },
                ]
              : o.trackingHistory;
          const changedFields: string[] = [];
          if (updates.status && updates.status !== o.status) changedFields.push(`status → ${updates.status}`);
          if (updates.shippingAddress && updates.shippingAddress !== o.shippingAddress) changedFields.push('shipping address');
          if (updates.billingAddress !== undefined && updates.billingAddress !== o.billingAddress) changedFields.push('billing address');
          if (updates.tags) changedFields.push('tags');
          if (updates.additionalDetails) changedFields.push('additional details');
          if (updates.trackingNumber !== undefined && updates.trackingNumber !== o.trackingNumber) changedFields.push('tracking');
          const nextTimeline =
            changedFields.length > 0
              ? [
                  {
                    id: `tl-edit-${Date.now()}`,
                    type: 'edit' as const,
                    message: `${actorName} edited the details of this order.`,
                    detail: `Updated: ${changedFields.join(', ')}.`,
                    author: actorName,
                    timestamp: nowIso,
                    source: 'workspace' as const,
                  },
                  ...(o.timeline || []),
                ]
              : o.timeline;
          return {
            ...o,
            ...updates,
            deliveredAt: updates.status === 'Delivered' ? o.deliveredAt || nowIso : o.deliveredAt,
            trackingHistory: nextHistory,
            timeline: nextTimeline,
          };
        }),
      }));

      try {
        const res = await patchShopifyOrder(existing.shopifyOrderId, {
          shippingAddress: updates.shippingAddress,
          tags: updates.tags,
          noteAttributes: updates.additionalDetails,
        });
        notify(`Order ${orderId} updated. ${res.live ? 'Pushed to Shopify.' : 'Saved to workspace.'}`);
      } catch {
        notify(`Order ${orderId} updated locally; Shopify push will retry on next sync.`);
      }
    },
    [portalState.orders, currentUser?.fullName, notify]
  );

  const handleBulkUpdateOrders = useCallback(
    (
      orderIds: string[],
      updates: Partial<Pick<Order, 'status' | 'fulfillmentStatus' | 'courier'>>
    ) => {
      const idSet = new Set(orderIds);
      const actorName = currentUser?.fullName || 'CS Team';
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (!idSet.has(o.id)) return o;
          const detail = [
            updates.fulfillmentStatus ? `Fulfillment → ${updates.fulfillmentStatus}` : '',
            updates.status ? `Status → ${updates.status}` : '',
            updates.courier ? `Courier → ${updates.courier}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const stageLabel =
            updates.fulfillmentStatus === 'Fulfilled'
              ? 'Marked as fulfilled'
              : updates.status
                ? `Bulk updated to ${updates.status}`
                : 'Bulk courier assigned';
          return {
            ...o,
            ...updates,
            deliveredAt: updates.status === 'Delivered' ? o.deliveredAt || nowIso : o.deliveredAt,
            trackingHistory: [
              ...o.trackingHistory,
              {
                id: `t-bulk-${Date.now()}-${o.id}`,
                stage: stageLabel,
                location: updates.courier || o.courier,
                timestamp: nowIso,
                detail,
              },
            ],
            timeline: [
              {
                id: `tl-bulk-${Date.now()}-${o.id}`,
                type: updates.fulfillmentStatus === 'Fulfilled' ? 'fulfillment' : 'edit',
                message:
                  updates.fulfillmentStatus === 'Fulfilled'
                    ? `${actorName} marked this order as fulfilled.`
                    : `${actorName} updated this order.`,
                detail,
                author: actorName,
                timestamp: nowIso,
                source: 'workspace',
              },
              ...(o.timeline || []),
            ],
          };
        }),
      }));
      notify(
        updates.fulfillmentStatus === 'Fulfilled'
          ? `Marked ${orderIds.length} selected order(s) as fulfilled.`
          : `Updated ${orderIds.length} selected order(s).`
      );
    },
    [currentUser?.fullName, notify]
  );

  const handleFulfillOrder = useCallback(
    async (
      orderId: string,
      payload: {
        courier: string;
        trackingNumber?: string;
        trackingUrl?: string;
        notifyCustomer: boolean;
        lineItems?: OrderFulfillmentItem[];
      }
    ) => {
      const existing = portalState.orders.find((o) => o.id === orderId);
      if (!existing) return;

      const actorName = currentUser?.fullName || 'CS Team';
      const res = await fulfillShopifyOrder(existing.shopifyOrderId, payload);
      const nowIso = new Date().toISOString();
      const requestedMap = new Map<string, number>();
      if (payload.lineItems && payload.lineItems.length > 0) {
        for (const li of payload.lineItems) {
          requestedMap.set(li.sku, (requestedMap.get(li.sku) || 0) + Math.max(0, Math.floor(li.quantity)));
        }
      }

      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const fulfilledItems: OrderFulfillmentItem[] = [];
          const nextItems = o.items.map((item) => {
            const already = Math.max(0, item.fulfilledQty ?? 0);
            const remaining = Math.max(0, item.quantity - already);
            if (remaining === 0) return item;
            if (requestedMap.size === 0) {
              fulfilledItems.push({ sku: item.sku, name: item.name, quantity: remaining });
              return { ...item, fulfilledQty: item.quantity };
            }
            const reqQty = requestedMap.get(item.sku) || 0;
            const addQty = Math.min(remaining, reqQty);
            if (addQty > 0) {
              fulfilledItems.push({ sku: item.sku, name: item.name, quantity: addQty });
              return { ...item, fulfilledQty: already + addQty };
            }
            return item;
          });

          const allFulfilled = nextItems.every((i) => (i.fulfilledQty ?? 0) >= i.quantity);
          const nextFulfillmentStatus = allFulfilled
            ? 'Fulfilled'
            : nextItems.some((i) => (i.fulfilledQty ?? 0) > 0)
              ? 'Partially fulfilled'
              : o.fulfillmentStatus || 'Unfulfilled';

          const shipmentRecord: OrderFulfillmentRecord = {
            id: `ful-${Date.now()}`,
            createdAt: nowIso,
            courier: res.courier,
            trackingNumber: res.trackingNumber || '',
            trackingUrl: res.trackingUrl || undefined,
            notifyCustomer: payload.notifyCustomer,
            fulfilledBy: actorName,
            items: fulfilledItems.length > 0
              ? fulfilledItems
              : o.items.map((i) => ({ sku: i.sku, name: i.name, quantity: i.quantity })),
          };

          const unitSummary = shipmentRecord.items
            .map((i) => `${i.quantity}× ${i.sku}`)
            .join(', ');
          const trackingDetail = res.trackingNumber
            ? `${unitSummary} · Tracking # ${res.trackingNumber} via ${res.courier}${res.live ? ' (Shopify synced)' : ''}`
            : `${unitSummary} · Carrier: ${res.courier}${res.live ? ' (Shopify synced)' : ' (workspace)'}`;

          return {
            ...o,
            status: allFulfilled ? 'Shipped' : o.status === 'Pending' ? 'Processing' : o.status,
            fulfillmentStatus: nextFulfillmentStatus,
            courier: res.courier,
            trackingNumber: res.trackingNumber || o.trackingNumber,
            trackingUrl: res.trackingUrl || o.trackingUrl,
            items: nextItems,
            fulfillments: [shipmentRecord, ...(o.fulfillments || [])],
            trackingHistory: [
              ...o.trackingHistory,
              {
                id: `t-ful-${Date.now()}`,
                stage: allFulfilled ? 'Fulfillment created' : 'Partial fulfillment created',
                location: res.courier,
                timestamp: nowIso,
                detail: trackingDetail,
              },
            ],
            timeline: [
              {
                id: `tl-ful-${Date.now()}`,
                type: 'fulfillment',
                message: allFulfilled
                  ? `${actorName} marked this order as fulfilled.`
                  : `${actorName} fulfilled ${shipmentRecord.items.reduce((s, i) => s + i.quantity, 0)} item(s) (partial).`,
                detail: trackingDetail,
                author: actorName,
                timestamp: nowIso,
                source: res.live ? 'shopify' : 'workspace',
              },
              ...(o.timeline || []),
            ],
          };
        }),
      }));
      notify(res.message);
    },
    [portalState.orders, currentUser?.fullName, notify]
  );

  const handleFlagTrackingException = useCallback(
    (orderId: string, exception: { code: TrackingExceptionInfo['code']; note: string }) => {
      const actorName = currentUser?.fullName || 'CS Team';
      const nowIso = new Date().toISOString();
      const note = exception.note.trim();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                trackingException: {
                  code: exception.code,
                  note,
                  flaggedAt: nowIso,
                  flaggedBy: actorName,
                },
                trackingHistory: [
                  ...o.trackingHistory,
                  {
                    id: `t-exc-${Date.now()}`,
                    stage: `Delivery exception: ${exception.code}`,
                    location: o.courier,
                    timestamp: nowIso,
                    detail: note || `Flagged by ${actorName}.`,
                  },
                ],
                timeline: [
                  {
                    id: `tl-exc-${Date.now()}`,
                    type: 'tracking',
                    message: `${actorName} flagged a delivery exception (${exception.code}).`,
                    detail: note || undefined,
                    author: actorName,
                    timestamp: nowIso,
                    source: 'workspace',
                  },
                  ...(o.timeline || []),
                ],
              }
            : o
        ),
      }));
      notify(`Flagged ${exception.code} on ${orderId}.`);
    },
    [currentUser?.fullName, notify]
  );

  const handleResolveTrackingException = useCallback(
    (orderId: string) => {
      const actorName = currentUser?.fullName || 'CS Team';
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId || !o.trackingException) return o;
          const prevCode = o.trackingException.code;
          return {
            ...o,
            trackingException: {
              ...o.trackingException,
              resolvedAt: nowIso,
            },
            trackingHistory: [
              ...o.trackingHistory,
              {
                id: `t-exc-res-${Date.now()}`,
                stage: 'Delivery exception resolved',
                location: o.courier,
                timestamp: nowIso,
                detail: `${prevCode} cleared by ${actorName}.`,
              },
            ],
            timeline: [
              {
                id: `tl-exc-res-${Date.now()}`,
                type: 'tracking',
                message: `${actorName} resolved the delivery exception (${prevCode}).`,
                author: actorName,
                timestamp: nowIso,
                source: 'workspace',
              },
              ...(o.timeline || []),
            ],
          };
        }),
      }));
      notify(`Resolved delivery exception on ${orderId}.`);
    },
    [currentUser?.fullName, notify]
  );

  const handleRefundOrder = useCallback(
    async (
      orderId: string,
      payload: { amountPhp: number; reason: string; restock: boolean }
    ) => {
      const existing = portalState.orders.find((o) => o.id === orderId);
      if (!existing) return;

      const res = await refundShopifyOrder(existing.shopifyOrderId, payload);
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? applyOrderRefund(
                o,
                res.amountPhp,
                payload.reason,
                payload.restock,
                currentUser?.fullName || 'CS Team',
                res.live ? 'shopify' : 'workspace',
                nowIso
              )
            : o
        ),
      }));
      notify(res.message);
    },
    [portalState.orders, currentUser?.fullName, notify]
  );

  const handleAddOrderNote = useCallback(
    (orderId: string, author: string, body: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                notes: [...o.notes, { id: `n-${Date.now()}`, author, body, createdAt: nowIso }],
                timeline: [
                  {
                    id: `tl-note-${Date.now()}`,
                    type: 'note',
                    message: `Note updated by ${author}.`,
                    detail: body,
                    author,
                    timestamp: nowIso,
                    source: 'workspace',
                  },
                  ...(o.timeline || []),
                ],
              }
            : o
        ),
      }));
      const target = portalState.orders.find((o) => o.id === orderId);
      if (target?.shopifyOrderId) {
        void patchShopifyOrder(target.shopifyOrderId, { note: body }).catch(() => {});
      }
      notify(`Note added to ${orderId}.`);
    },
    [portalState.orders, notify]
  );

  const handleAddTimelineComment = useCallback(
    (orderId: string, author: string, body: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                timeline: [
                  {
                    id: `tl-cmt-${Date.now()}`,
                    type: 'comment',
                    message: `${author} commented`,
                    detail: body,
                    author,
                    timestamp: nowIso,
                    source: 'workspace',
                  },
                  ...(o.timeline || []),
                ],
              }
            : o
        ),
      }));
      notify(`Comment posted to ${orderId} timeline.`);
    },
    [notify]
  );

  const handleCancelOrder = useCallback(
    async (orderId: string, reason: string, restock: boolean) => {
      const existing = portalState.orders.find((o) => o.id === orderId);
      if (!existing) return;

      const nowIso = new Date().toISOString();
      setPortalState((prev) => {
        let nextInventory = prev.inventory;
        let nextLogs = prev.stockLogs;

        if (restock) {
          existing.items.forEach((line) => {
            const adj = applyStockAdjustment(nextInventory, line.sku, line.quantity, nowIso);
            if (adj) {
              nextInventory = adj.updatedItems;
              nextLogs = [
                {
                  id: `log-${Date.now()}-${line.sku}`,
                  sku: line.sku,
                  productName: line.name,
                  delta: line.quantity,
                  previousQty: adj.previousQty,
                  newQty: adj.newQty,
                  reason: `Cancelled Order ${orderId} Restock`,
                  actor: currentUser?.fullName || 'CS Team',
                  createdAt: nowIso,
                },
                ...nextLogs,
              ];
            }
          });
        }

        return {
          ...prev,
          inventory: nextInventory,
          stockLogs: nextLogs,
          orders: prev.orders.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  status: 'Cancelled',
                  fulfillmentStatus: restock ? 'Restocked' : o.fulfillmentStatus || 'Unfulfilled',
                  paymentStatus: 'refunded',
                  eta: 'Cancelled',
                  cancelReason: reason,
                  trackingHistory: [
                    ...o.trackingHistory,
                    {
                      id: `t-cancel-${Date.now()}`,
                      stage: 'Cancelled',
                      location: 'CS Desk',
                      timestamp: nowIso,
                      detail: `Reason: ${reason}${restock ? ' · Items restocked' : ''}.`,
                    },
                  ],
                  timeline: [
                    {
                      id: `tl-cancel-${Date.now()}`,
                      type: 'cancel',
                      message: `${currentUser?.fullName || 'CS Team'} cancelled this order.`,
                      detail: `Reason: ${reason}${restock ? ' · Items restocked' : ''}.`,
                      author: currentUser?.fullName || 'CS Team',
                      timestamp: nowIso,
                      source: 'workspace',
                    },
                    ...(o.timeline || []),
                  ],
                }
              : o
          ),
        };
      });

      try {
        const res = await cancelShopifyOrder(existing.shopifyOrderId, { reason, restock });
        notify(`Order ${orderId} cancelled. ${res.live ? 'Synced to Shopify.' : ''}`);
      } catch {
        notify(`Order ${orderId} cancelled in workspace.`);
      }
    },
    [portalState.orders, currentUser?.fullName, notify]
  );

  const handleCreateOrder = useCallback(
    (draft: {
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      shippingAddress: string;
      city: string;
      region: DeliveryRegion;
      productName: string;
      sku: string;
      quantity: number;
      unitPricePhp: number;
      paymentMethod: string;
    }) => {
      const nextNum = 10483 + portalState.orders.length;
      const nowIso = new Date().toISOString();
      const newOrder: Order = {
        id: `#URX-${nextNum}`,
        shopifyOrderId: String(589234150 + portalState.orders.length),
        customerName: draft.customerName,
        customerEmail: draft.customerEmail,
        customerPhone: draft.customerPhone,
        createdAt: nowIso,
        totalPhp: draft.quantity * draft.unitPricePhp,
        refundedPhp: 0,
        refunds: [],
        paymentMethod: draft.paymentMethod,
        paymentStatus: draft.paymentMethod === 'COD' ? 'pending' : 'paid',
        status: 'Pending',
        fulfillmentStatus: 'Unfulfilled',
        salesChannel: 'Portal Draft',
        shippingAddress: draft.shippingAddress,
        city: draft.city,
        region: draft.region,
        courier: 'Uratex Dedicated Fleet',
        trackingNumber: '',
        eta: 'Pending dispatch confirmation',
        items: [
          {
            sku: draft.sku,
            name: draft.productName,
            variant: 'Standard',
            quantity: draft.quantity,
            unitPricePhp: draft.unitPricePhp,
          },
        ],
        notes: [],
        tags: ['Manual Entry'],
        timeline: [
          {
            id: `tl-new-${Date.now()}`,
            type: 'system',
            message: `${currentUser?.fullName || 'CS Team'} created this order manually.`,
            author: currentUser?.fullName || 'CS Team',
            timestamp: nowIso,
            source: 'workspace',
          },
        ],
        trackingHistory: [
          {
            id: `t-new-${Date.now()}`,
            stage: 'Order Created',
            location: 'Uratex Ecomm Portal',
            timestamp: nowIso,
            detail: 'Created manually by Customer Service.',
          },
        ],
        source: 'workspace',
      };

      setPortalState((prev) => ({
        ...prev,
        orders: [newOrder, ...prev.orders],
      }));
      setSelectedOrderId(newOrder.id);
      notify(`Created order ${newOrder.id} for ${newOrder.customerName}.`);
    },
    [portalState.orders.length, notify]
  );

  const handleUpdateTicketMeta = useCallback(
    (
      ticketId: string,
      updates: Partial<Pick<InquiryTicket, 'status' | 'priority' | 'assignee'>>
    ) => {
      const nowIso = new Date().toISOString();
      const actorName = currentUser?.fullName || 'CS Team';
      setPortalState((prev) => {
        const target = prev.inquiries.find((t) => t.id === ticketId);
        const changes: string[] = [];
        if (target) {
          if (updates.status && updates.status !== target.status) changes.push(`status → ${updates.status}`);
          if (updates.priority && updates.priority !== target.priority) changes.push(`priority → ${updates.priority}`);
          if (updates.assignee && updates.assignee !== target.assignee) changes.push(`assignee → ${updates.assignee}`);
        }
        return {
          ...prev,
          inquiries: prev.inquiries.map((t) => {
            if (t.id !== ticketId) return t;
            const nextStatus = updates.status ?? t.status;
            return {
              ...t,
              ...updates,
              updatedAt: nowIso,
              resolvedAt: nextStatus === 'Resolved' ? t.resolvedAt || nowIso : undefined,
            };
          }),
          orders:
            target?.orderId && changes.length > 0
              ? prev.orders.map((o) =>
                  o.id === target.orderId
                    ? {
                        ...o,
                        timeline: [
                          {
                            id: `tl-inq-${Date.now()}-${ticketId}`,
                            type: 'inquiry' as const,
                            message: `Support ticket ${ticketId} updated.`,
                            detail: `${changes.join(' · ')} (by ${actorName})`,
                            author: actorName,
                            timestamp: nowIso,
                            source: 'workspace' as const,
                          },
                          ...(o.timeline || []),
                        ],
                      }
                    : o
                )
              : prev.orders,
        };
      });
      notify(`Updated ticket ${ticketId}.`);
    },
    [currentUser?.fullName, notify]
  );

  const handleAutoEscalateOverdue = useCallback(() => {
    const nowIso = new Date().toISOString();
    const result = autoEscalateOverdueTickets(portalState.inquiries, nowIso, 'SLA Watchdog');
    if (result.escalatedCount > 0) {
      setPortalState((prev) => {
        const escalated = autoEscalateOverdueTickets(prev.inquiries, nowIso, 'SLA Watchdog');
        const prevPriority = new Map(prev.inquiries.map((t) => [t.id, t.priority]));
        const escalatedOrderNotes = new Map<string, string[]>();
        for (const t of escalated.updatedInquiries) {
          if (t.orderId && prevPriority.get(t.id) !== t.priority && t.priority === 'Urgent') {
            const list = escalatedOrderNotes.get(t.orderId) || [];
            list.push(t.id);
            escalatedOrderNotes.set(t.orderId, list);
          }
        }
        return {
          ...prev,
          inquiries: escalated.updatedInquiries,
          orders:
            escalatedOrderNotes.size > 0
              ? prev.orders.map((o) => {
                  const ids = escalatedOrderNotes.get(o.id);
                  if (!ids) return o;
                  return {
                    ...o,
                    timeline: [
                      {
                        id: `tl-inq-esc-${Date.now()}-${o.id}`,
                        type: 'inquiry' as const,
                        message: `Ticket ${ids.join(', ')} auto-escalated to Urgent (SLA breach).`,
                        author: 'SLA Watchdog',
                        timestamp: nowIso,
                        source: 'workspace' as const,
                      },
                      ...(o.timeline || []),
                    ],
                  };
                })
              : prev.orders,
        };
      });
    }
    notify(
      result.escalatedCount > 0
        ? `Auto-escalated ${result.escalatedCount} breached ticket(s) to Urgent priority.`
        : 'All breached tickets are already escalated to Urgent.'
    );
  }, [portalState.inquiries, notify]);

  const handleSendTicketMessage = useCallback(
    (ticketId: string, role: 'agent' | 'internal', senderName: string, body: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => {
        const target = prev.inquiries.find((t) => t.id === ticketId);
        return {
          ...prev,
          inquiries: prev.inquiries.map((t) =>
            t.id === ticketId
              ? {
                  ...t,
                  status: role === 'agent' && t.status === 'Open' ? 'In Progress' : t.status,
                  updatedAt: nowIso,
                  messages: [
                    ...t.messages,
                    { id: `m-${Date.now()}`, senderName, senderRole: role, body, createdAt: nowIso },
                  ],
                }
              : t
          ),
          orders: target?.orderId
            ? prev.orders.map((o) =>
                o.id === target.orderId
                  ? {
                      ...o,
                      timeline: [
                        {
                          id: `tl-inq-msg-${Date.now()}-${ticketId}`,
                          type: 'inquiry' as const,
                          message:
                            role === 'internal'
                              ? `Internal note added on ticket ${ticketId}.`
                              : `${senderName} replied to customer on ticket ${ticketId}.`,
                          detail: body.slice(0, 180),
                          author: senderName,
                          timestamp: nowIso,
                          source: 'workspace' as const,
                        },
                        ...(o.timeline || []),
                      ],
                    }
                  : o
              )
            : prev.orders,
        };
      });
      notify(role === 'internal' ? `Internal note saved on ${ticketId}.` : `Reply sent on ${ticketId}.`);
    },
    [notify]
  );

  const handleCreateTicket = useCallback(
    (draft: {
      customerName: string;
      customerEmail: string;
      orderId?: string;
      channel: InquiryTicket['channel'];
      category: InquiryCategory;
      priority: InquiryPriority;
      subject: string;
      body: string;
      assignee: string;
    }) => {
      const nowIso = new Date().toISOString();
      const newId = `TKT-${2042 + portalState.inquiries.length}`;
      const ticket: InquiryTicket = {
        id: newId,
        orderId: draft.orderId,
        customerName: draft.customerName,
        customerEmail: draft.customerEmail,
        channel: draft.channel,
        category: draft.category,
        subject: draft.subject,
        status: 'Open',
        priority: draft.priority,
        assignee: draft.assignee,
        createdAt: nowIso,
        updatedAt: nowIso,
        slaTargetHours: draft.priority === 'Urgent' ? 4 : draft.priority === 'High' ? 6 : 12,
        messages: [
          {
            id: `m-${Date.now()}`,
            senderName: draft.customerName,
            senderRole: 'customer',
            body: draft.body,
            createdAt: nowIso,
          },
        ],
      };
      setPortalState((prev) => ({
        ...prev,
        inquiries: [ticket, ...prev.inquiries],
        orders: draft.orderId
          ? prev.orders.map((o) =>
              o.id === draft.orderId
                ? {
                    ...o,
                    timeline: [
                      {
                        id: `tl-inq-new-${Date.now()}`,
                        type: 'inquiry' as const,
                        message: `Support ticket ${ticket.id} opened (${ticket.category}).`,
                        detail: `${ticket.subject} · Priority: ${ticket.priority}`,
                        author: ticket.assignee,
                        timestamp: nowIso,
                        source: 'workspace' as const,
                      },
                      ...(o.timeline || []),
                    ],
                  }
                : o
            )
          : prev.orders,
      }));
      setSelectedTicketId(ticket.id);
      notify(`Created ticket ${ticket.id}.`);
    },
    [portalState.inquiries.length, notify]
  );

  const handleCreateRma = useCallback(
    (draft: {
      orderId: string;
      sku: string;
      productName: string;
      customerName: string;
      customerEmail: string;
      type: RmaType;
      reason: string;
      pickupDate?: string;
      assignee: string;
    }) => {
      const nowIso = new Date().toISOString();
      const newRma: RmaClaim = {
        id: `RMA-${4013 + portalState.rmaClaims.length}`,
        orderId: draft.orderId,
        customerName: draft.customerName,
        customerEmail: draft.customerEmail,
        sku: draft.sku,
        productName: draft.productName,
        type: draft.type,
        status: 'Requested',
        reason: draft.reason,
        pickupDate: draft.pickupDate,
        resolutionNotes: 'Initial claim logged by CS desk.',
        assignee: draft.assignee,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setPortalState((prev) => ({
        ...prev,
        rmaClaims: [newRma, ...prev.rmaClaims],
        orders: prev.orders.map((o) =>
          o.id === draft.orderId
            ? {
                ...o,
                timeline: [
                  {
                    id: `tl-rma-new-${Date.now()}`,
                    type: 'rma' as const,
                    message: `${newRma.id} opened (${newRma.type}).`,
                    detail: `${newRma.productName} · ${newRma.reason}`,
                    author: newRma.assignee,
                    timestamp: nowIso,
                    source: 'workspace' as const,
                  },
                  ...(o.timeline || []),
                ],
              }
            : o
        ),
      }));
      notify(`Logged ${newRma.id} for order ${newRma.orderId}.`);
    },
    [portalState.rmaClaims.length, notify]
  );

  const handleUpdateRma = useCallback(
    (
      rmaId: string,
      updates: Partial<Pick<RmaClaim, 'status' | 'pickupDate' | 'replacementTracking' | 'resolutionNotes' | 'assignee'>>
    ) => {
      const nowIso = new Date().toISOString();
      const actorName = currentUser?.fullName || 'CS Team';
      setPortalState((prev) => {
        const target = prev.rmaClaims.find((r) => r.id === rmaId);
        const detailParts: string[] = [];
        if (updates.status) detailParts.push(`Status → ${updates.status}`);
        if (updates.pickupDate) detailParts.push(`Pickup: ${updates.pickupDate}`);
        if (updates.replacementTracking) detailParts.push(`Replacement tracking: ${updates.replacementTracking}`);
        if (updates.resolutionNotes) detailParts.push(updates.resolutionNotes);
        return {
          ...prev,
          rmaClaims: prev.rmaClaims.map((r) =>
            r.id === rmaId ? { ...r, ...updates, updatedAt: nowIso } : r
          ),
          orders: target
            ? prev.orders.map((o) =>
                o.id === target.orderId
                  ? {
                      ...o,
                      timeline: [
                        {
                          id: `tl-rma-upd-${Date.now()}-${rmaId}`,
                          type: 'rma' as const,
                          message: `${rmaId} updated${updates.status ? ` to ${updates.status}` : ''}.`,
                          detail: detailParts.join(' · ') || undefined,
                          author: actorName,
                          timestamp: nowIso,
                          source: 'workspace' as const,
                        },
                        ...(o.timeline || []),
                      ],
                    }
                  : o
              )
            : prev.orders,
        };
      });
      notify(`Updated ${rmaId}${updates.status ? ` → ${updates.status}` : ''}.`);
    },
    [currentUser?.fullName, notify]
  );

  const handleCreateReplacementOrder = useCallback(
    (rma: RmaClaim) => {
      if (rma.replacementOrderId) {
        setSelectedOrderId(rma.replacementOrderId);
        setActiveView('orders');
        return;
      }
      const original = portalState.orders.find((o) => o.id === rma.orderId);
      const actorName = currentUser?.fullName || 'CS Team';
      const nowIso = new Date().toISOString();
      const nextNum = 10483 + portalState.orders.length;
      const replacementId = `#URX-RPL-${nextNum}`;

      const replacementOrder: Order = {
        id: replacementId,
        shopifyOrderId: `rpl-${Date.now()}`,
        customerName: rma.customerName,
        customerEmail: rma.customerEmail,
        customerPhone: original?.customerPhone || '',
        createdAt: nowIso,
        totalPhp: 0,
        subtotalPhp: 0,
        shippingFeePhp: 0,
        taxPhp: 0,
        refundedPhp: 0,
        refunds: [],
        paymentMethod: 'Warranty Replacement',
        paymentStatus: 'paid',
        status: 'Processing',
        fulfillmentStatus: 'Unfulfilled',
        salesChannel: 'RMA Replacement',
        shippingAddress: original?.shippingAddress || 'Verify shipping address with customer',
        city: original?.city || 'Quezon City',
        region: original?.region || 'Metro Manila',
        courier: original?.courier || 'Uratex Dedicated Fleet',
        trackingNumber: '',
        eta: 'Pending replacement dispatch',
        items: [
          {
            sku: rma.sku,
            name: rma.productName,
            variant: 'Warranty Replacement',
            quantity: 1,
            fulfilledQty: 0,
            unitPricePhp: 0,
          },
        ],
        notes: [
          {
            id: `n-rpl-${Date.now()}`,
            author: actorName,
            body: `₱0 warranty replacement generated from ${rma.id} (original order ${rma.orderId}).`,
            createdAt: nowIso,
          },
        ],
        tags: ['Warranty Replacement', rma.id],
        replacementForOrderId: rma.orderId,
        timeline: [
          {
            id: `tl-rpl-new-${Date.now()}`,
            type: 'rma',
            message: `${actorName} created ₱0 replacement order from ${rma.id}.`,
            detail: `Original order: ${rma.orderId} · Item: ${rma.sku}`,
            author: actorName,
            timestamp: nowIso,
            source: 'workspace',
          },
        ],
        trackingHistory: [
          {
            id: `t-rpl-${Date.now()}`,
            stage: 'Replacement order created',
            location: 'Uratex Ecomm Portal',
            timestamp: nowIso,
            detail: `Linked to ${rma.id} / ${rma.orderId}`,
          },
        ],
        source: 'workspace',
      };

      setPortalState((prev) => ({
        ...prev,
        orders: [
          replacementOrder,
          ...prev.orders.map((o) =>
            o.id === rma.orderId
              ? {
                  ...o,
                  timeline: [
                    {
                      id: `tl-rma-rpl-${Date.now()}`,
                      type: 'rma' as const,
                      message: `Created replacement order ${replacementId} for ${rma.id}.`,
                      detail: `${rma.productName} (₱0 warranty replacement)`,
                      author: actorName,
                      timestamp: nowIso,
                      source: 'workspace' as const,
                    },
                    ...(o.timeline || []),
                  ],
                }
              : o
          ),
        ],
        rmaClaims: prev.rmaClaims.map((r) =>
          r.id === rma.id
            ? {
                ...r,
                status: 'Replacement Dispatched',
                replacementOrderId: replacementId,
                updatedAt: nowIso,
              }
            : r
        ),
      }));

      setSelectedOrderId(replacementId);
      setActiveView('orders');
      notify(`Created replacement order ${replacementId} for ${rma.id}.`);
    },
    [portalState.orders, currentUser?.fullName, notify]
  );

  const handleAddCustomerNote = useCallback(
    (customerEmail: string, author: string, body: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        customerNotes: [
          {
            id: `cn-${Date.now()}`,
            customerEmail,
            author,
            body,
            createdAt: nowIso,
          },
          ...prev.customerNotes,
        ],
      }));
      notify(`Saved note for ${customerEmail}.`);
    },
    [notify]
  );

  const handleAdjustStock = useCallback(
    (sku: string, delta: number, reason: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => {
        const res = applyStockAdjustment(prev.inventory, sku, delta, nowIso);
        if (!res) return prev;
        const item = prev.inventory.find((i) => i.sku === sku);
        return {
          ...prev,
          inventory: res.updatedItems,
          stockLogs: [
            {
              id: `log-${Date.now()}`,
              sku,
              productName: item ? `${item.name} (${item.sizeVariant})` : sku,
              delta,
              previousQty: res.previousQty,
              newQty: res.newQty,
              reason,
              actor: currentUser?.fullName || 'CS Team',
              createdAt: nowIso,
            },
            ...prev.stockLogs,
          ],
        };
      });
      notify(`Stock updated for ${sku} (${delta >= 0 ? `+${delta}` : delta}).`);
    },
    [currentUser?.fullName, notify]
  );

  const handlePullShopifyInventory = useCallback(async () => {
    try {
      const res = await pullShopifyInventory();
      if (res.live && res.levels.length > 0) {
        const map = new Map(res.levels.map((l) => [l.sku.toLowerCase(), l.onHand]));
        setPortalState((prev) => ({
          ...prev,
          inventory: prev.inventory.map((item) => {
            const liveQty = map.get(item.sku.toLowerCase());
            return typeof liveQty === 'number' ? { ...item, onHand: liveQty } : item;
          }),
          lastSyncedAt: res.syncedAt || new Date().toISOString(),
        }));
        notify(`Pulled live stock quantities for ${res.levels.length} Shopify variants.`);
      } else {
        notify(res.message);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to pull Shopify inventory.');
    }
  }, [notify]);

  const handlePushShopifyInventory = useCallback(
    async (sku: string, onHand: number) => {
      try {
        const res = await pushShopifyInventory({ sku, onHand });
        notify(res.message);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed to push ${sku} to Shopify.`);
      }
    },
    [notify]
  );

  const handleCreateTransfer = useCallback(
    (draft: {
      sku: string;
      quantity: number;
      fromHub: WarehouseHub;
      toHub: WarehouseHub;
      referenceNote: string;
    }) => {
      const nowIso = new Date().toISOString();
      const item = portalState.inventory.find((i) => i.sku === draft.sku);
      const id = `TRF-${882 + portalState.stockTransfers.length}`;
      setPortalState((prev) => ({
        ...prev,
        stockTransfers: [
          {
            id,
            sku: draft.sku,
            productName: item ? `${item.name} (${item.sizeVariant})` : draft.sku,
            quantity: draft.quantity,
            fromHub: draft.fromHub,
            toHub: draft.toHub,
            status: 'Requested',
            requestedBy: currentUser?.fullName || 'CS Team',
            referenceNote: draft.referenceNote,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          ...prev.stockTransfers,
        ],
      }));
      notify(`Created transfer ${id}: ${draft.quantity}× ${draft.sku} → ${draft.toHub}.`);
    },
    [portalState.inventory, portalState.stockTransfers.length, currentUser?.fullName, notify]
  );

  const handleUpdateTransferStatus = useCallback(
    (transferId: string, status: TransferStatus) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => {
        const trf = prev.stockTransfers.find((t) => t.id === transferId);
        let nextInventory = prev.inventory;
        let nextLogs = prev.stockLogs;

        if (trf && status === 'Received') {
          const applied = applyHubTransfer(nextInventory, trf, nowIso);
          if (applied) {
            nextInventory = applied.updatedItems;
            nextLogs = [
              {
                id: `log-trf-${Date.now()}`,
                sku: trf.sku,
                productName: trf.productName,
                delta: 0,
                previousQty: applied.previousQty,
                newQty: applied.newQty,
                reason: `Hub Transfer ${trf.id} (${trf.fromHub} → ${trf.toHub})`,
                actor: currentUser?.fullName || 'CS Team',
                createdAt: nowIso,
              },
              ...nextLogs,
            ];
          }
        }

        return {
          ...prev,
          inventory: nextInventory,
          stockLogs: nextLogs,
          stockTransfers: prev.stockTransfers.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  status,
                  updatedAt: nowIso,
                  receivedAt: status === 'Received' ? nowIso : t.receivedAt,
                }
              : t
          ),
        };
      });
      notify(`Transfer ${transferId} marked ${status}.`);
    },
    [currentUser?.fullName, notify]
  );

  const handleCommitAudit = useCallback(
    (draft: {
      warehouse: WarehouseHub;
      auditor: string;
      notes: string;
      lines: AuditLine[];
      totalVarianceUnits: number;
      totalVarianceValuePhp: number;
    }) => {
      const nowIso = new Date().toISOString();
      const auditId = `AUD-${nowIso.slice(0, 10).replaceAll('-', '')}-${String(portalState.auditSessions.length + 1).padStart(2, '0')}`;
      setPortalState((prev) => {
        const nextInventory = applyAuditCommit(prev.inventory, draft.lines, nowIso);
        const varianceLogs = draft.lines
          .filter((l) => l.varianceUnits !== 0)
          .map((l) => ({
            id: `log-aud-${Date.now()}-${l.sku}`,
            sku: l.sku,
            productName: l.productName,
            delta: l.varianceUnits,
            previousQty: l.systemQty,
            newQty: l.countedQty,
            reason: `Audit ${auditId}: ${l.reasonCode}`,
            actor: draft.auditor,
            createdAt: nowIso,
          }));

        return {
          ...prev,
          inventory: nextInventory,
          stockLogs: [...varianceLogs, ...prev.stockLogs],
          auditSessions: [
            {
              id: auditId,
              warehouse: draft.warehouse,
              auditor: draft.auditor,
              status: 'Committed',
              createdAt: nowIso,
              totalVarianceUnits: draft.totalVarianceUnits,
              totalVarianceValuePhp: draft.totalVarianceValuePhp,
              notes: draft.notes,
              lines: draft.lines,
            },
            ...prev.auditSessions,
          ],
        };
      });
      notify(
        `Committed cycle count ${auditId} (${draft.warehouse}). Net variance: ${draft.totalVarianceUnits > 0 ? `+${draft.totalVarianceUnits}` : draft.totalVarianceUnits} units.`
      );
    },
    [portalState.auditSessions.length, notify]
  );

  const handleAddCannedReply = useCallback(
    (title: string, category: InquiryCategory, body: string) => {
      setPortalState((prev) => ({
        ...prev,
        cannedReplies: [
          ...prev.cannedReplies,
          { id: `cr-${Date.now()}`, title, category, body },
        ],
      }));
      notify(`Saved template "${title}".`);
    },
    [notify]
  );

  const handleDeleteCannedReply = useCallback((id: string) => {
    setPortalState((prev) => ({
      ...prev,
      cannedReplies: prev.cannedReplies.filter((c) => c.id !== id),
    }));
  }, []);

  const sampleDataSummary = useMemo(() => countSampleData(portalState), [portalState]);

  const handleRemoveSampleData = useCallback(() => {
    setPortalState((prev) => removeSampleData(prev));
    setSelectedOrderId(null);
    setSelectedTicketId(null);
    notify('Sample data removed. Live Shopify orders and custom records were kept.');
  }, [notify]);

  const handleAddSampleData = useCallback(() => {
    setPortalState((prev) => addSampleData(prev));
    notify('Sample Uratex Philippines data added to workspace.');
  }, [notify]);

  const handleResetWorkspace = useCallback(() => {
    const fresh = resetPortalState();
    setPortalState(fresh);
    setSelectedOrderId(null);
    setSelectedTicketId(null);
    notify('Workspace reset to default Uratex Philippines dataset.');
  }, [notify]);

  if (!currentUser) {
    return <LoginView onLogin={handleLogin} notice={authNotice} />;
  }

  const canSync = hasPermission(currentUser, 'shopify:sync');
  const headerAction =
    activeView === 'inquiries'
      ? { label: 'View orders', onClick: () => handleNavigate('orders') }
      : canSync
        ? { label: isSyncing ? syncProgressLabel : 'Sync Shopify', onClick: () => void handleSyncShopify() }
        : { label: null, onClick: () => {} };

  return (
    <>
    <AppShell
      activeView={activeView}
      onNavigate={handleNavigate}
      activeAnalyticsReport={activeAnalyticsReport}
      onSelectAnalyticsReport={(report) => {
        setActiveAnalyticsReport(report);
        handleNavigate('analytics');
      }}
      openOrdersCount={kpis.openOrders}
      openInquiriesCount={kpis.openInquiries}
      openRmaCount={openRmaCount}
      lowStockCount={kpis.lowStockSkus}
      d1Bound={d1Bound}
      d1SaveStatus={d1SaveStatus}
      d1SaveError={d1SaveError}
      shopifyStatus={shopifyStatus}
      toastMessage={toastMessage}
      onDismissToast={() => setToastMessage(null)}
      headerActionLabel={headerAction.label}
      onHeaderAction={headerAction.onClick}
      currentUser={currentUser}
      onLogout={() => void handleLogout()}
      onOpenChangePassword={() => setShowUserSettings(true)}
    >
      {activeView === 'overview' && (
        <OverviewView
          orders={portalState.orders}
          inquiries={portalState.inquiries}
          inventory={portalState.inventory}
          onNavigate={setActiveView}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
          onSelectTicket={(ticketId) => {
            setSelectedTicketId(ticketId);
            setActiveView('inquiries');
          }}
        />
      )}

      {activeView === 'orders' && (
        <OrdersView
          orders={portalState.orders}
          inventory={portalState.inventory}
          currentUser={currentUser}
          selectedOrderId={selectedOrderId}
          onSelectOrder={setSelectedOrderId}
          onUpdateOrder={handleUpdateOrder}
          onBulkUpdateOrders={handleBulkUpdateOrders}
          onFulfillOrder={handleFulfillOrder}
          onRefundOrder={handleRefundOrder}
          onAddOrderNote={handleAddOrderNote}
          onAddTimelineComment={handleAddTimelineComment}
          onCancelOrder={handleCancelOrder}
          onCreateOrder={handleCreateOrder}
          shopifyStatus={shopifyStatus}
          onOpenSettings={
            hasPermission(currentUser, 'settings:view')
              ? () => handleNavigate('settings')
              : undefined
          }
        />
      )}

      {activeView === 'tracking' && (
        <TrackingView
          orders={portalState.orders}
          currentUser={currentUser}
          onInspectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
          onFlagException={handleFlagTrackingException}
          onResolveException={handleResolveTrackingException}
        />
      )}

      {activeView === 'inquiries' && (
        <InquiriesView
          inquiries={portalState.inquiries}
          orders={portalState.orders}
          cannedReplies={portalState.cannedReplies}
          selectedTicketId={selectedTicketId}
          onSelectTicket={setSelectedTicketId}
          onUpdateTicketMeta={handleUpdateTicketMeta}
          onAutoEscalateOverdue={handleAutoEscalateOverdue}
          onSendMessage={handleSendTicketMessage}
          onCreateTicket={handleCreateTicket}
          onOpenOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
        />
      )}

      {activeView === 'rma' && (
        <RmaView
          rmaClaims={portalState.rmaClaims}
          orders={portalState.orders}
          onCreateRma={handleCreateRma}
          onUpdateRma={handleUpdateRma}
          onCreateReplacementOrder={handleCreateReplacementOrder}
          canCreateReplacement={
            hasPermission(currentUser, 'orders:edit') || hasPermission(currentUser, 'orders:fulfill')
          }
          onOpenOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
        />
      )}

      {activeView === 'customers' && (
        <CustomersView
          orders={portalState.orders}
          inquiries={portalState.inquiries}
          rmaClaims={portalState.rmaClaims}
          customerNotes={portalState.customerNotes}
          onAddCustomerNote={handleAddCustomerNote}
          onOpenOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
          onOpenTicket={(ticketId) => {
            setSelectedTicketId(ticketId);
            setActiveView('inquiries');
          }}
        />
      )}

      {activeView === 'inventory' && (
        <InventoryView
          inventory={portalState.inventory}
          stockLogs={portalState.stockLogs}
          stockTransfers={portalState.stockTransfers}
          auditSessions={portalState.auditSessions}
          onAdjustStock={handleAdjustStock}
          onPullShopifyInventory={handlePullShopifyInventory}
          onPushShopifyInventory={handlePushShopifyInventory}
          onCreateTransfer={handleCreateTransfer}
          onUpdateTransferStatus={handleUpdateTransferStatus}
          onCommitAudit={handleCommitAudit}
        />
      )}

      {activeView === 'analytics' && (
        <AnalyticsView
          orders={portalState.orders}
          inquiries={portalState.inquiries}
          inventory={portalState.inventory}
          rmaClaims={portalState.rmaClaims}
          activeReport={activeAnalyticsReport}
          onSelectReport={setActiveAnalyticsReport}
          canExport={hasPermission(currentUser, 'analytics:export')}
          onInspectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
        />
      )}

      {activeView === 'users' &&
        (hasPermission(currentUser, 'users:manage') || hasPermission(currentUser, 'roles:manage')) && (
          <UsersView
            currentUser={currentUser}
            onNotify={notify}
            onRbacUpdated={() => void handleRbacUpdated()}
          />
        )}

      {activeView === 'security' && hasPermission(currentUser, 'users:manage') && (
        <SecurityView onNotify={notify} />
      )}

      {activeView === 'settings' && hasPermission(currentUser, 'settings:view') && (
        <SettingsView
          shopifyStatus={shopifyStatus}
          credentialsStatus={credentialsStatus}
          d1Bound={d1Bound}
          webhookEvents={webhookEvents}
          lastSyncedAt={portalState.lastSyncedAt}
          isSyncing={isSyncing}
          cannedReplies={portalState.cannedReplies}
          onRefreshStatus={refreshShopifyStatus}
          onSaveCredentials={handleSaveCredentials}
          onGenerateToken={handleGenerateToken}
          onClearCredentials={handleClearCredentials}
          onSyncShopify={handleSyncShopify}
          onAddCannedReply={handleAddCannedReply}
          onDeleteCannedReply={handleDeleteCannedReply}
          sampleDataSummary={sampleDataSummary}
          onAddSampleData={handleAddSampleData}
          onRemoveSampleData={handleRemoveSampleData}
          onResetWorkspace={handleResetWorkspace}
          canManageCredentials={hasPermission(currentUser, 'shopify:credentials')}
          canResetWorkspace={hasPermission(currentUser, 'workspace:reset')}
        />
      )}
    </AppShell>
    <UserSettingsModal
      open={showUserSettings}
      user={currentUser}
      onClose={() => setShowUserSettings(false)}
      onProfileUpdated={(updatedUser, msg) => {
        setCurrentUser(updatedUser);
        notify(msg);
      }}
      onPasswordUpdated={(msg) => notify(msg)}
    />
    </>
  );
}
